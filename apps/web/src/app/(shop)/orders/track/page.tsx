'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatVnd, orderStatusLabel, PublicOrderLookupSchema } from '@handmade/shared-types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

const LIFECYCLE_STEPS = [
  { key: 'PENDING', label: 'Chờ xác nhận' },
  { key: 'CONFIRMED', label: 'Đã xác nhận' },
  { key: 'CRAFTING', label: 'Thợ đang móc' },
  { key: 'PACKAGING', label: 'Kiểm định QC' },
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
    quantity: number;
    unitPriceVnd: number;
    variantLabel: string;
    customOptions?: { engravedName?: string; note?: string } | null;
  }>;
}

function OrderTrackContent() {
  const searchParams = useSearchParams();
  const [code, setCode] = useState(searchParams.get('code') ?? '');
  const [identity, setIdentity] = useState('');
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function lookupOrder(orderCode: string) {
    const trimmed = orderCode.trim();
    const credentials = identity.includes('@') ? { email: identity.trim() } : { phoneLast4: identity.trim() };
    const parsed = PublicOrderLookupSchema.safeParse({ orderCode: trimmed, ...credentials });
    if (!parsed.success) { setError('Nhập mã đơn và email hoặc 4 số cuối số điện thoại đặt hàng.'); return; }
    setLoading(true);
    setError(null);
    setOrder(null);
    try {
      const res = await fetch(
        `${API_BASE}/nosql-lab/orders/track/${encodeURIComponent(trimmed)}?${new URLSearchParams(parsed.data.email ? { email: parsed.data.email } : { phoneLast4: parsed.data.phoneLast4! })}`,
        { cache: 'no-store' },
      );
      const json = (await res.json()) as TrackedOrder & { message?: string };
      if (!res.ok) {
        setError(json.message ?? 'Không tìm thấy đơn hàng với mã này.');
        return;
      }
      setOrder(json);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = searchParams.get('code');
    if (initial) setCode(initial);
  }, [searchParams]);

  const activeIdx = order
    ? ['DELIVERY_FAILED', 'RETURNED'].includes(order.status) ?
      LIFECYCLE_STEPS.findIndex((s) => s.key === 'SHIPPING') :
      LIFECYCLE_STEPS.findIndex((s) => s.key === order.status)
    : -1;

  return (
    <section className="section">
      <div className="container" style={{ maxWidth: '860px', display: 'grid', gap: '24px' }}>
        <form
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
            onChange={(e) => setCode(e.target.value)}
            style={{
              flex: '1 1 280px',
              height: '46px',
              padding: '0 16px',
              borderRadius: '999px',
              border: '1px solid var(--line)',
            }}
          />
          <input type="text" aria-label="Email hoặc 4 số cuối điện thoại đặt hàng" placeholder="Email hoặc 4 số cuối điện thoại" value={identity} onChange={(e) => setIdentity(e.target.value)} required style={{ flex: '1 1 220px', height: '46px', padding: '0 16px', borderRadius: '999px', border: '1px solid var(--line)' }} />
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? 'Đang tra cứu...' : 'Tra cứu tiến độ'}
          </button>
        </form>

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

            {/* Order progress */}
            {order.status !== 'CANCELLED' ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(115px, 1fr))',
                  gap: '10px',
                }}
              >
                {LIFECYCLE_STEPS.map((step, idx) => {
                  const done = idx <= activeIdx;
                  return (
                    <div
                      key={step.key}
                      style={{
                        padding: '12px',
                        borderRadius: '12px',
                        border: done ? '1.5px solid var(--coral)' : '1px solid var(--line)',
                        background: done ? 'var(--coral-soft)' : '#faf8f5',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '.74rem', fontWeight: 800, color: done ? 'var(--coral-dark)' : 'var(--muted)' }}>
                        Bước {idx + 1}
                      </div>
                      <div style={{ fontSize: '.84rem', fontWeight: 700, marginTop: '2px' }}>
                        {step.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div style={{ padding: '12px 16px', borderRadius: '12px', background: '#fef2f2', color: '#991b1b', fontWeight: 600 }}>
                Đơn hàng này đã bị hủy và hoàn kho tự động.
              </div>
            )}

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

            <div style={{ display: 'grid', gap: '8px' }}>
              <strong>Sản phẩm trong đơn ({order.items.length}):</strong>
              {order.items.map((it, i) => (
                <div
                  key={i}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: '1px solid var(--line)',
                  }}
                >
                  <div>
                    <strong>{it.productName}</strong> × {it.quantity}
                    {it.customOptions?.engravedName ? (
                      <div className="muted" style={{ fontSize: '.8rem' }}>
                        Cá nhân hóa: {it.customOptions.engravedName}
                      </div>
                    ) : null}
                  </div>
                  <span className="money">{formatVnd(it.unitPriceVnd * it.quantity)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default function OrderTrackPage() {
  return (
    <>
      <div className="page-hero">
        <div className="container">
          <div className="breadcrumbs">
            <a href="/">Trang chủ</a>
            <span>/</span>
            <span>Tra cứu đơn hàng</span>
          </div>
          <h1>Tra cứu tiến độ đơn hàng</h1>
          <p>Nhập mã đơn hàng để theo dõi trực tiếp từng công đoạn chế tác thủ công và vận chuyển.</p>
        </div>
      </div>
      <Suspense fallback={<div className="container section">Đang tải...</div>}>
        <OrderTrackContent />
      </Suspense>
    </>
  );
}
