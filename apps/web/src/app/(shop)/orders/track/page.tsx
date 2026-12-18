'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatVnd, orderStatusLabel, PublicOrderLookupSchema, type OrderDetail } from '@handmade/shared-types';
import { getMemberSession, memberFetch } from '../../../../features/commerce/storefront-session';
import './order-track.css';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

const LIFECYCLE_STEPS = [
  { key: 'PENDING', label: 'Chờ xác nhận' },
  { key: 'CONFIRMED', label: 'Đã xác nhận' },
  { key: 'CRAFTING', label: 'Đang chế tác' },
  { key: 'PACKAGING', label: 'Đang đóng gói' },
  { key: 'SHIPPING', label: 'Đang giao hàng' },
  { key: 'DELIVERED', label: 'Đã giao hàng' },
  { key: 'COMPLETED', label: 'Hoàn thành' },
];

interface TrackedOrder {
  orderCode: string;
  status: string;
  paymentMethod: string;
  codStatus?: string;
  shipping?: { carrierName: string; serviceName: string; trackingNumber: string;
    estimatedDeliveryDate: string; deliveryAttempts: number;
    lastDeliveryFailureReason?: string;
    trackingEvents?: Array<{ status: string; time: string; description?: string }> } | null;
  totalVnd: number;
  createdAt: string;
  recipientCity: string;
  craftingAssignedTo?: { artisanName?: string } | null;
  statusHistory: Array<{ status: string; note?: string; timestamp?: string }>;
  items: Array<{
    productName: string;
    productSlug?: string;
    quantity: number;
    unitPriceVnd: number;
    variantLabel: string;
    customOptions?: { engravedName?: string; note?: string } | null;
  }>;
}

function timelineTime(value?: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString('vi-VN', {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
  });
}

function OrderTrackContent() {
  const searchParams = useSearchParams();
  const initialCode = searchParams.get('code');
  const [code, setCode] = useState(initialCode ?? '');
  const [identity, setIdentity] = useState('');
  const [otp, setOtp] = useState('');
  const [verificationRequested, setVerificationRequested] = useState(false);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [memberMode, setMemberMode] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function loadMemberOrder(orderCode: string) {
    const trimmed = orderCode.trim();
    if (!trimmed) { setError('Nhập mã đơn hàng.'); return; }
    setLoading(true);
    setError(null);
    setNotice(null);
    setOrder(null);
    try {
      const response = await memberFetch(`${API_BASE}/orders/${encodeURIComponent(trimmed)}`, { cache: 'no-store' });
      if (response.status === 404) {
        setMemberMode(false);
        setNotice('Đơn này không thuộc tài khoản hiện tại. Bạn có thể tra cứu bằng email đặt hàng.');
        return;
      }
      if (!response.ok) {
        setError('Không thể tải đơn hàng. Vui lòng thử lại.');
        return;
      }
      const detail = await response.json() as OrderDetail;
      setOrder({
        orderCode: detail.orderCode,
        status: detail.status,
        paymentMethod: detail.paymentMethod,
        codStatus: detail.codStatus,
        shipping: detail.shipping ? { ...detail.shipping, trackingNumber: detail.shipping.trackingNumber ?? '' } : null,
        totalVnd: detail.totalVnd,
        createdAt: detail.createdAt,
        recipientCity: detail.shippingAddress.city,
        craftingAssignedTo: detail.craftingAssignedTo,
        statusHistory: detail.statusHistory ?? [],
        items: detail.items,
      });
    } catch {
      setError('Không thể kết nối để tải đơn hàng. Vui lòng thử lại.');
    } finally {
      setLoading(false);
    }
  }

  async function lookupOrder(orderCode: string) {
    const trimmed = orderCode.trim();
    const parsed = PublicOrderLookupSchema.safeParse({ orderCode: trimmed, email: identity.trim() });
    if (!parsed.success) { setError('Nhập mã đơn và email đặt hàng hợp lệ.'); return; }
    setLoading(true);
    setError(null);
    setNotice(null);
    setOrder(null);
    try {
      const res = await fetch(`${API_BASE}/nosql-lab/orders/track/request`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data), cache: 'no-store',
      });
      const json = (await res.json()) as { message?: string };
      if (!res.ok) {
        setError(json.message ?? 'Chưa thể gửi mã xác thực.');
        return;
      }
      setVerificationRequested(true);
      setNotice('Nếu mã đơn và email khớp, mã xác thực sẽ được gửi đến email đặt hàng.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function verifyOrder() {
    setLoading(true);
    setError(null);
    try {
      const verified = await fetch(`${API_BASE}/nosql-lab/orders/track/verify`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderCode: code.trim(), email: identity.trim(), otp: otp.trim() }), cache: 'no-store',
      });
      if (!verified.ok) { setError('Mã xác thực không hợp lệ hoặc đã hết hạn.'); return; }
      const { token } = (await verified.json()) as { token: string };
      const response = await fetch(`${API_BASE}/nosql-lab/orders/track/${encodeURIComponent(code.trim())}`, {
        headers: { 'x-order-lookup-token': token }, cache: 'no-store',
      });
      if (!response.ok) { setError('Không thể tải đơn hàng. Vui lòng thử lại.'); return; }
      setOrder((await response.json()) as TrackedOrder);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!initialCode) {
      window.location.replace('/account?tab=orders');
      return;
    }
    setCode(initialCode);
    const session = getMemberSession();
    if (session) {
      setMemberMode(true);
      setIdentity(session.user.email);
      void loadMemberOrder(initialCode);
    }
    setSessionChecked(true);
  }, [initialCode]);

  const terminalStatus = order ? ['CANCELLED', 'DELIVERY_FAILED', 'RETURNED'].includes(order.status) : false;
  const currentStepIndex = order ? LIFECYCLE_STEPS.findIndex((step) => step.key === order.status) : -1;
  const reachedStepIndex = order ? currentStepIndex >= 0 ? currentStepIndex : Math.max(0,
    ...order.statusHistory.map((entry) => LIFECYCLE_STEPS.findIndex((step) => step.key === entry.status))) : -1;
  const timelineSteps = order ? LIFECYCLE_STEPS.filter((step, index) =>
    (terminalStatus ? index <= reachedStepIndex : index >= reachedStepIndex) || index === 0 ||
    order.statusHistory.some((entry) => entry.status === step.key)) : [];

  if (!sessionChecked) return <div className="container section" role="status">Đang tải đơn hàng...</div>;

  return (
    <>
    <div className="page-hero">
      <div className="container">
        <div className="breadcrumbs">
          <a href="/">Trang chủ</a>
          <span>/</span>
          <span>{memberMode ? 'Chi tiết đơn hàng' : 'Theo dõi đơn hàng'}</span>
        </div>
        <h1>{memberMode ? 'Chi tiết đơn hàng' : 'Theo dõi đơn hàng'}</h1>
        <p>{memberMode
          ? 'Theo dõi trạng thái và hành trình giao hàng của đơn bạn đã đặt.'
          : 'Xác thực email đặt hàng để xem trạng thái và hành trình giao hàng.'}</p>
      </div>
    </div>
    <section className="section">
      <div className="container" style={{ maxWidth: '860px', display: 'grid', gap: '24px' }}>
        {memberMode ? (
          <a href="/account?tab=orders" className="btn btn-outline" style={{ justifySelf: 'start' }}>← Đơn hàng của tôi</a>
        ) : <form
          className="surface"
          onSubmit={(e) => {
            e.preventDefault();
            void lookupOrder(code);
          }}
          style={{ padding: '24px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}
        >
          <input
            type="text"
            aria-label="Nhập mã đơn hàng"
            placeholder="Nhập mã đơn hàng (ví dụ: ML-...)"
            value={code}
            onChange={(e) => { setCode(e.target.value); setOrder(null); setVerificationRequested(false); setNotice(null); }}
            style={{
              flex: '1 1 280px',
              height: '46px',
              padding: '0 16px',
              borderRadius: '999px',
              border: '1px solid var(--line)',
            }}
          />
          <input type="email" aria-label="Email đặt hàng" placeholder="Email đặt hàng" value={identity} onChange={(e) => { setIdentity(e.target.value); setVerificationRequested(false); setOrder(null); setNotice(null); }} required style={{ flex: '1 1 220px', height: '46px', padding: '0 16px', borderRadius: '999px', border: '1px solid var(--line)' }} />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Đang xử lý...' : 'Gửi mã xác thực'}
          </button>
        </form>}

        {memberMode && code && loading ? <p role="status">Đang tải chi tiết đơn hàng...</p> : null}

        {notice ? <p role="status" className="muted" style={{ margin: 0 }}>{notice}</p> : null}

        {verificationRequested && !order ? <form className="surface" onSubmit={(event) => { event.preventDefault(); void verifyOrder(); }} style={{ padding: '24px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <label htmlFor="order-otp">Nhập mã 6 số đã gửi đến email</label>
          <input id="order-otp" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" value={otp} onChange={(event) => setOtp(event.target.value)} required />
          <button type="submit" className="btn btn-primary" disabled={loading}>Xác thực và xem đơn</button>
        </form> : null}

        {error ? (
          <div
            role="alert"
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        ) : null}

        {order ? (
          <div className="surface" style={{ padding: '28px', display: 'grid', gap: '24px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <span className="eyebrow">Đơn hàng {order.orderCode}</span>
                <h2 style={{ margin: 0 }}>Trạng thái: {orderStatusLabel(order.status)}</h2>
                <span className="muted" style={{ fontSize: '.86rem' }}>
                  Đặt lúc {new Date(order.createdAt).toLocaleString('vi-VN')} • Giao tới {order.recipientCity} • {order.paymentMethod}
                </span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className="muted" style={{ fontSize: '.82rem', display: 'block' }}>Tổng thanh toán</span>
                <strong className="money" style={{ fontSize: '1.35rem', color: 'var(--coral-dark)' }}>
                  {formatVnd(order.totalVnd)}
                </strong>
              </div>
            </div>

            <section aria-labelledby="order-timeline-title" className="order-timeline-section">
              <div className="order-timeline-heading">
                <h3 id="order-timeline-title">Tiến độ đơn hàng</h3>
                <span>{orderStatusLabel(order.status)}</span>
              </div>
              <ol className="order-timeline" aria-label="Tiến độ đơn hàng">
                {timelineSteps.map((step) => {
                  const index = LIFECYCLE_STEPS.findIndex((entry) => entry.key === step.key);
                  const current = !terminalStatus && step.key === order.status;
                  const upcoming = index > reachedStepIndex;
                  const event = [...order.statusHistory].reverse().find((entry) => entry.status === step.key);
                  const time = timelineTime(event?.timestamp ?? (step.key === 'PENDING' ? order.createdAt : undefined));
                  return <li key={step.key} className={`order-timeline-item ${current ? 'is-current' : upcoming ? 'is-upcoming' : 'is-done'}`}
                    aria-current={current ? 'step' : undefined}>
                    <span className="order-timeline-dot" aria-hidden="true" />
                    <div className="order-timeline-content">
                      <strong>{step.label}</strong>
                      <span>{time ?? (current ? 'Đang thực hiện' : upcoming ? 'Chưa bắt đầu' : 'Đã qua bước này')}</span>
                      {event?.note ? <p>{event.note}</p> : null}
                    </div>
                  </li>;
                })}
                {terminalStatus ? <li className="order-timeline-item is-current" aria-current="step">
                  <span className="order-timeline-dot" aria-hidden="true" />
                  <div className="order-timeline-content">
                    <strong>{orderStatusLabel(order.status)}</strong>
                    <span>{timelineTime([...order.statusHistory].reverse().find((entry) => entry.status === order.status)?.timestamp) ?? 'Đang cập nhật'}</span>
                  </div>
                </li> : null}
              </ol>
            </section>

            {order.status === 'CANCELLED' ? <div role="status" className="order-state-note">
              Đơn hàng này đã bị hủy.
            </div> : null}

            {order.status === 'DELIVERY_FAILED' && <div role="status" style={{ padding: '12px 16px', borderRadius: '12px', background: '#fff4e6', color: '#7d4a16' }}>
              Giao hàng chưa thành công. Shop sẽ liên hệ để sắp xếp giao lại hoặc hoàn hàng.
              {order.shipping?.lastDeliveryFailureReason && <p>Lý do: {order.shipping.lastDeliveryFailureReason}</p>}
            </div>}
            {order.status === 'RETURNED' && <div role="status" style={{ padding: '12px 16px', borderRadius: '12px', background: '#fff4e6', color: '#7d4a16' }}>
              Đơn đã được hoàn về shop. Vui lòng liên hệ shop nếu bạn cần hỗ trợ.
            </div>}

            {order.craftingAssignedTo?.artisanName ? (
              <div style={{ padding: '12px 16px', borderRadius: '12px', background: '#faf8f5', border: '1px solid var(--line)' }}>
                Thợ thủ công phụ trách chế tác: <strong>{order.craftingAssignedTo.artisanName}</strong>
              </div>
            ) : null}

            {order.shipping && <div style={{ padding: '12px 16px', borderRadius: '12px', border: '1px solid var(--line)' }}>
              <strong>Vận chuyển:</strong> {order.shipping.carrierName} · {order.shipping.serviceName}
              {order.shipping.trackingNumber && <p>Mã vận đơn: {order.shipping.trackingNumber}</p>}
              {order.shipping.estimatedDeliveryDate && <p>Dự kiến giao: {order.shipping.estimatedDeliveryDate}</p>}
              {order.shipping.deliveryAttempts > 1 && <p>Đã thử giao {order.shipping.deliveryAttempts} lần</p>}
              {order.shipping.trackingEvents?.length ? <ol aria-label="Hành trình vận chuyển">
                {order.shipping.trackingEvents.map((event, index) => <li key={`${event.time}-${index}`}>
                  {new Date(event.time).toLocaleString('vi-VN')} · {event.description || event.status}
                </li>)}
              </ol> : null}
              {order.paymentMethod === 'COD' && <p>Thu hộ COD: {order.codStatus === 'REMITTED_TO_SHOP' ? 'Đã đối soát về shop' :
                order.codStatus === 'COLLECTED_BY_CARRIER' ? 'Đơn vị vận chuyển đã thu, đang chờ đối soát' : 'Chưa thu/đối soát'}</p>}
            </div>}

            <section className="order-products" aria-label="Sản phẩm trong đơn">
              <h3>Sản phẩm trong đơn ({order.items.length})</h3>
              {order.items.map((it, i) => (
                <div key={`${it.productSlug ?? it.productName}-${i}`} className="order-product-row">
                  <div className="order-product-info">
                    <strong>{it.productName}</strong>
                    <span className="muted">{it.variantLabel} · Số lượng {it.quantity}</span>
                    {it.customOptions?.engravedName ? (
                      <div className="muted" style={{ fontSize: '.8rem' }}>
                        Cá nhân hóa: {it.customOptions.engravedName}
                      </div>
                    ) : null}
                  </div>
                  <div className="order-product-actions">
                    <strong className="money">{formatVnd(it.unitPriceVnd * it.quantity)}</strong>
                    {it.productSlug ? <a className="btn btn-outline btn-sm" href={`/products/${encodeURIComponent(it.productSlug)}`}>
                      Xem lại sản phẩm
                    </a> : null}
                  </div>
                </div>
              ))}
            </section>
          </div>
        ) : null}
      </div>
    </section>
    </>
  );
}

export default function OrderTrackPage() {
  return (
    <Suspense fallback={<div className="container section">Đang tải...</div>}>
      <OrderTrackContent />
    </Suspense>
  );
}
