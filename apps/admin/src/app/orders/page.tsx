'use client';

import { adminFetch } from '@/features/admin-session';

import React, { useEffect, useState } from 'react';
import type {
  AuthSession,
  CraftingAssignment,
  OrderAnalyticsResponse,
  OrderDetail,
  OrderStatus,
  ReviewSummary,
  UserProfile,
} from '@handmade/shared-types';
import { AdminOrdersManager } from '@/features/orders/admin-orders-manager';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export default function AdminOrdersPage() {
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [reviews, setReviews] = useState<ReviewSummary[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [analytics, setAnalytics] = useState<OrderAnalyticsResponse | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [session, setSession, sessionReady] = useStaffSession(true);
  const headers = session ? { Authorization: `Bearer ${session.accessToken}` } : undefined;

  async function refreshAll() {
    if (!session) return;
    try {
      const [ordersRes, reviewsRes, usersRes, analyticsRes] = await Promise.all([
        adminFetch(`${DEFAULT_API_BASE}/orders`, { cache: 'no-store', headers }),
        ['admin', 'owner'].includes(session.user.role) ? adminFetch(`${DEFAULT_API_BASE}/reviews`, { cache: 'no-store', headers }) : null,
        ['admin', 'owner'].includes(session.user.role) ? adminFetch(`${DEFAULT_API_BASE}/auth/users`, { cache: 'no-store', headers }) : null,
        ['admin', 'owner'].includes(session.user.role) ? adminFetch(`${DEFAULT_API_BASE}/orders/analytics`, { cache: 'no-store', headers }) : null,
      ]);
      if (ordersRes.status === 401) {
        setSession(null);
        throw new Error('Phiên quản trị đã hết hạn. Vui lòng đăng nhập lại.');
      }
      if (ordersRes.ok) {
        const data = (await ordersRes.json()) as { items: OrderDetail[] };
        setOrders(data.items);
      }
      if (reviewsRes?.ok) {
        const data = (await reviewsRes.json()) as { items: ReviewSummary[] };
        setReviews(data.items);
      }
      if (usersRes?.ok) {
        const data = (await usersRes.json()) as { items: UserProfile[] };
        setUsers(data.items);
      }
      if (analyticsRes?.ok) {
        setAnalytics((await analyticsRes.json()) as OrderAnalyticsResponse);
      }
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  useEffect(() => {
    void refreshAll();
  }, [session]);

  async function createArtisan(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/auth/artisans`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Không thể tạo tài khoản thợ.');
      form.reset();
      setFeedback(`Đã tạo tài khoản cho ${result.fullName}.`);
      await refreshAll();
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function saveProgress(event: React.FormEvent<HTMLFormElement>, orderCode: string) {
    event.preventDefault();
    const data = [...new FormData(event.currentTarget)].filter(([, value]) => value !== '');
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/crafting-progress`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(Object.fromEntries(data)),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Không thể cập nhật tiến độ.');
      setFeedback('Đã cập nhật tiến độ chế tác.');
      await refreshAll();
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function handleUpdateOrderStatus(
    orderCode: string,
    nextStatus: OrderStatus,
    extra?: { note?: string; craftingAssignedTo?: CraftingAssignment; trackingNumber?: string;
      carrierCode?: 'STANDARD' | 'EXPRESS'; deliveryFailureReason?: string; restockReturnedItems?: boolean;
      redeliveryScheduledFor?: string; redeliveryCustomerConfirmed?: boolean; redeliveryFeeVnd?: number;
      returnReceivedConfirmed?: boolean; returnReceiptNote?: string },
  ) {
    try {
      const res = await adminFetch(
        `${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/status`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({
            status: nextStatus,
            ...(extra?.note ? { note: extra.note } : {}),
            ...(extra?.craftingAssignedTo ? { craftingAssignedTo: extra.craftingAssignedTo } : {}),
            ...(extra?.trackingNumber ? { trackingNumber: extra.trackingNumber } : {}),
            ...(extra?.carrierCode ? { carrierCode: extra.carrierCode } : {}),
            ...(extra?.deliveryFailureReason ? { deliveryFailureReason: extra.deliveryFailureReason } : {}),
            ...(extra?.restockReturnedItems !== undefined ? { restockReturnedItems: extra.restockReturnedItems } : {}),
            ...(extra?.redeliveryScheduledFor ? { redeliveryScheduledFor: extra.redeliveryScheduledFor } : {}),
            ...(extra?.redeliveryCustomerConfirmed !== undefined ? { redeliveryCustomerConfirmed: extra.redeliveryCustomerConfirmed } : {}),
            ...(extra?.redeliveryFeeVnd !== undefined ? { redeliveryFeeVnd: extra.redeliveryFeeVnd } : {}),
            ...(extra?.returnReceivedConfirmed !== undefined ? { returnReceivedConfirmed: extra.returnReceivedConfirmed } : {}),
            ...(extra?.returnReceiptNote ? { returnReceiptNote: extra.returnReceiptNote } : {}),
          }),
        },
      );
      if (!res.ok) {
        const response = await res.json().catch(() => ({}));
        throw new Error(response.message ?? `Không thể cập nhật đơn hàng ${orderCode}`);
      }
      setFeedback(`Đã cập nhật đơn hàng ${orderCode} sang trạng thái ${nextStatus}`);
      await refreshAll();
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function handleUpdateCodStatus(orderCode: string, status: 'COLLECTED_BY_CARRIER' | 'REMITTED_TO_SHOP' | 'FAILED',
    details?: { collectedVnd?: number; feeVnd?: number; remittedVnd?: number; reconciliationReference?: string }) {
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/cod-status`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ status, ...details }),
      });
      if (!response.ok) throw new Error(((await response.json()) as { message?: string }).message ?? 'Không thể đối soát COD');
      setFeedback(`Đã cập nhật COD cho ${orderCode}`);
      await refreshAll();
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function handleCreateShipment(orderCode: string, parcel: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number; manualTrackingNumber?: string }) {
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/shipment`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(parcel),
      });
      if (!response.ok) throw new Error(((await response.json()) as { message?: string }).message ?? 'Không thể tạo vận đơn');
      setFeedback(`Đã tạo vận đơn cho ${orderCode}`);
      await refreshAll();
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function handlePrintShipmentLabel(orderCode: string) {
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/shipment-label`, {
        method: 'POST', headers,
      });
      if (!response.ok) throw new Error(((await response.json()) as { message?: string }).message ?? 'Không thể in nhãn');
      const { url } = (await response.json()) as { url: string };
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function handleSyncRatings() {
    try {
      const res = await adminFetch(`${DEFAULT_API_BASE}/reviews/sync-ratings`, { method: 'POST', headers });
      if (res.ok) {
        const data = (await res.json()) as { syncedProducts: number };
        setFeedback(`Đã đồng bộ ratingSummary ($merge) cho ${data.syncedProducts} sản phẩm`);
      }
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  async function handleReconcilePayment(orderCode: string) {
    try {
      const response = await adminFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/reconcile-payment`, { method: 'POST', headers });
      const result = await response.json() as { status?: string; message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Không thể đối soát VNPAY');
      setFeedback(`Đã đối soát đơn ${orderCode}: ${result.status ?? 'PENDING'}`);
      await refreshAll();
    } catch (error) { setFeedback((error as Error).message); }
  }

  async function handleReplyReview(reviewId: string, replyText: string) {
    try {
      const res = await adminFetch(
        `${DEFAULT_API_BASE}/reviews/${encodeURIComponent(reviewId)}/reply`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ reply: replyText }),
        },
      );
      if (res.ok) {
        setFeedback('Đã gửi phản hồi đánh giá khách hàng');
        await refreshAll();
      }
    } catch (error) {
      setFeedback((error as Error).message);
    }
  }

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">Quản lý đơn hàng</span>
          <h1>{session?.user.role === 'order_staff' ? 'Cập nhật tiến độ đơn hàng' : 'Đơn hàng COD • Đánh giá • Khách hàng'}</h1>
          <p>{session?.user.role === 'order_staff' ? 'Theo dõi và cập nhật trạng thái giao nhận của đơn.' : 'Xác nhận đơn hàng, hoàn kho tự động khi hủy và phản hồi đánh giá đã xác minh.'}</p>
        </div>
      </div>

      {feedback ? (
        <div
          role="status"
          style={{
            marginBottom: '18px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#d9f4e9',
            color: '#1e654f',
            fontWeight: 700,
          }}
        >
          {feedback}
        </div>
      ) : null}

      {session && ['admin', 'owner', 'order_staff'].includes(session.user.role) && <>
        {['admin', 'owner'].includes(session.user.role) && <form className="admin-card" onSubmit={createArtisan}>
          <h2>Tạo tài khoản thợ</h2>
          <div className="form-grid">
            <label className="field">Họ và tên<input name="fullName" required minLength={2} /></label>
            <label className="field">Email<input name="email" type="email" required /></label>
            <label className="field">Mật khẩu<input name="password" type="password" minLength={8} autoComplete="new-password" required /></label>
          </div>
          <button className="mini-btn" type="submit">Tạo tài khoản</button>
        </form>}
        <AdminOrdersManager
        staffMode={session.user.role === 'order_staff'}
        orders={orders}
        reviews={reviews}
        users={users}
        analytics={analytics}
        onUpdateOrderStatus={handleUpdateOrderStatus}
        onCreateShipment={['admin', 'owner'].includes(session.user.role) ? handleCreateShipment : undefined}
        onPrintShipmentLabel={['admin', 'owner'].includes(session.user.role) ? handlePrintShipmentLabel : undefined}
        onReplyReview={['admin', 'owner'].includes(session.user.role) ? handleReplyReview : undefined}
        onSyncRatings={['admin', 'owner'].includes(session.user.role) ? handleSyncRatings : undefined}
        onReconcilePayment={['admin', 'owner'].includes(session.user.role) ? handleReconcilePayment : undefined}
        onUpdateCodStatus={['admin', 'owner'].includes(session.user.role) ? handleUpdateCodStatus : undefined}
        />
      </>}
      {session?.user.role === 'artisan' && (
        <section className="admin-card">
          <h2>Đơn hàng được giao</h2>
          {!orders.length && <p>Chưa có đơn hàng được giao.</p>}
          {orders.map((order) => (
            <article key={order.id} className="admin-card">
              <h3>{order.orderCode} · {order.status}</h3>
              <ul>
                {order.items.filter((item) => item.customOptions).map((item, index) => (
                  <li key={index}>
                    {item.productName} × {item.quantity}
                    {item.customOptions?.engravedName && ` · Tên thêu ${item.customOptions.engravedName}`}
                    {item.customOptions?.embroideryColor && ` · Chỉ ${item.customOptions.embroideryColor}`}
                    {item.customOptions?.dressColor && ` · Trang phục ${item.customOptions.dressColor}`}
                    {item.customOptions?.note && ` · ${item.customOptions.note}`}
                  </li>
                ))}
              </ul>
              {order.status === 'CRAFTING' && (
                <form className="form-grid" onSubmit={(event) => void saveProgress(event, order.orderCode)}>
                  <label className="field">Ngày dự kiến
                    <input type="date" name="estimatedCompletionDate" defaultValue={order.craftingAssignedTo?.estimatedCompletionDate} />
                  </label>
                  <label className="field">Link ảnh tiến độ
                    <input type="url" name="progressPhotoUrl" defaultValue={order.craftingAssignedTo?.progressPhotoUrl} />
                  </label>
                  <label className="field">Ghi chú<input name="note" maxLength={300} /></label>
                  <div>
                    <button className="mini-btn" type="submit">Lưu tiến độ</button>
                    <button className="mini-btn" type="button" onClick={() =>
                      handleUpdateOrderStatus(order.orderCode, 'PACKAGING')}>Bàn giao đóng gói</button>
                  </div>
                </form>
              )}
            </article>
          ))}
        </section>
      )}
      {!sessionReady && <div className="admin-card" role="status">Đang khôi phục phiên quản trị...</div>}
      {sessionReady && !session && <StaffLogin allowArtisan onLogin={setSession} />}
    </div>
  );
}
