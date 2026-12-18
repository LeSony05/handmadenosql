'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { formatVnd, type OrderDetail, type UserProfile } from '@handmade/shared-types';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export default function DeliveryPage() {
  const [session, setSession, ready] = useStaffSession(false, true);
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [drivers, setDrivers] = useState<UserProfile[]>([]);
  const [selectedDriver, setSelectedDriver] = useState<Record<string, string>>({});
  const [failureReason, setFailureReason] = useState<Record<string, string>>({});
  const [receivedBy, setReceivedBy] = useState<Record<string, string>>({});
  const [codCollected, setCodCollected] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const isAdmin = session ? ['admin', 'owner', 'order_staff'].includes(session.user.role) : false;

  const refresh = useCallback(async () => {
    if (!session) return;
    const headers = { Authorization: `Bearer ${session.accessToken}` };
    try {
      const [ordersResponse, usersResponse] = await Promise.all([
        adminFetch(`${API}/${isAdmin ? 'delivery/dispatch' : 'delivery/orders'}`, { headers, cache: 'no-store' }),
        isAdmin ? adminFetch(`${API}/auth/users`, { headers, cache: 'no-store' }) : null,
      ]);
      if (!ordersResponse.ok) throw new Error('Không tải được danh sách đơn giao hàng.');
      setOrders(((await ordersResponse.json()) as { items: OrderDetail[] }).items);
      if (usersResponse?.ok) {
        const users = ((await usersResponse.json()) as { items: UserProfile[] }).items;
        setDrivers(users.filter((user) => user.role === 'delivery' && user.status === 'active'));
      }
    } catch (error) { setMessage((error as Error).message); }
  }, [session, isAdmin]);

  useEffect(() => { void refresh(); }, [refresh]);

  async function submit(path: string, body: object, success: string) {
    if (!session) return;
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}${path}`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Không thể cập nhật đơn.');
      setMessage(success);
      await refresh();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function createDriver(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}/auth/delivery-staff`, {
        method: 'POST', headers: { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fields.get('deliveryStaffFullName'),
          email: fields.get('deliveryStaffEmail'),
          phone: fields.get('deliveryStaffPhone'),
          password: fields.get('deliveryStaffPassword'),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Không tạo được tài khoản nhân viên.');
      form.reset(); setMessage(`Đã tạo tài khoản giao hàng cho ${result.fullName}.`);
      await refresh();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin allowDelivery onLogin={setSession} />;

  const visible = isAdmin
    ? orders.filter((order) => order.deliveryAssignedTo || order.status === 'PACKAGING' && order.shipping?.carrierCode !== 'GHN')
    : orders.filter((order) => ['PACKAGING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED'].includes(order.status));

  return <div className="delivery-page">
    <section className="admin-card">
      <span className="eyebrow">Vận hành cửa hàng</span>
      <h1>Bộ phận giao hàng</h1>
      <p className="muted">{isAdmin ? 'Phân công đơn đã đóng gói cho nhân viên shop. Đơn GHN tiếp tục xử lý tại trang Đơn hàng.' :
        'Chỉ hiển thị đơn được phân công cho bạn. Hãy xác nhận khi nhận kiện và sau mỗi lần giao.'}</p>
      {message && <p role="status">{message}</p>}
      <button type="button" className="btn btn-outline" onClick={() => void refresh()}>Làm mới đơn</button>
    </section>

    {isAdmin && <section className="admin-card delivery-staff-card">
      <div className="admin-card-head"><div><h2>Tạo tài khoản nhân viên giao hàng</h2>
        <p className="muted">Nhân viên sẽ dùng tài khoản này để xem và cập nhật các đơn được phân công.</p></div></div>
      <form onSubmit={createDriver} autoComplete="off" className="delivery-staff-form">
        <label className="field">Họ và tên<input name="deliveryStaffFullName" autoComplete="off" minLength={2} maxLength={100} required /></label>
        <label className="field">Email nhân viên<input name="deliveryStaffEmail" type="email" autoComplete="off" required /></label>
        <label className="field">Số điện thoại<input name="deliveryStaffPhone" type="tel" autoComplete="off" pattern="(0|\\+84)[35789][0-9]{8}" required /></label>
        <label className="field">Mật khẩu ban đầu<input name="deliveryStaffPassword" type="password" autoComplete="new-password" minLength={8} required /></label>
        <div className="delivery-staff-actions"><button className="btn btn-primary" type="submit" disabled={busy}>Tạo nhân viên</button></div>
      </form>
    </section>}

    <section className="admin-card">
      <h2>{isAdmin ? 'Đơn chờ phân công và đang giao' : 'Đơn được giao cho tôi'}</h2>
      {visible.length === 0 && <p className="muted">Chưa có đơn giao hàng.</p>}
      <div style={{ display: 'grid', gap: 14 }}>
        {visible.map((order) => <article key={order.id} className="admin-card" style={{ margin: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div><strong>{order.orderCode}</strong> · {order.status}<br />
              <span className="muted">{order.shippingAddress.recipientName} · {order.shippingAddress.phone}</span></div>
            <strong>{order.paymentMethod === 'COD' ? `Thu hộ ${formatVnd(order.codAmountVnd ?? order.totalVnd)}` : 'Đã thanh toán trước'}</strong>
          </div>
          <p>{[order.shippingAddress.street, order.shippingAddress.ward, order.shippingAddress.district,
            order.shippingAddress.city].filter(Boolean).join(', ')}</p>
          <p className="muted">{order.items.map((item) => `${item.productName} ×${item.quantity}`).join(' · ')}</p>
          {order.deliveryAssignedTo && <p>Nhân viên: <strong>{order.deliveryAssignedTo.driverName}</strong>
            {order.deliveryAssignedTo.pickedUpAt ? ' · Đã nhận kiện' : ' · Chờ nhận kiện'}</p>}
          {isAdmin && order.status === 'PACKAGING' && !order.deliveryAssignedTo?.pickedUpAt && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select aria-label={`Nhân viên giao ${order.orderCode}`} value={selectedDriver[order.orderCode] ?? order.deliveryAssignedTo?.driverId ?? ''}
              onChange={(event) => setSelectedDriver((current) => ({ ...current, [order.orderCode]: event.target.value }))}>
              <option value="">Chọn nhân viên</option>
              {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.fullName}</option>)}
            </select>
            <button type="button" className="btn btn-primary" disabled={busy || !(selectedDriver[order.orderCode] ?? order.deliveryAssignedTo?.driverId)}
              onClick={() => void submit(`/delivery/orders/${encodeURIComponent(order.orderCode)}/assign`,
                { driverId: selectedDriver[order.orderCode] ?? order.deliveryAssignedTo?.driverId }, 'Đã phân công đơn.')}>
              {order.deliveryAssignedTo ? 'Đổi phân công' : 'Phân công'}</button>
          </div>}
          {!isAdmin && order.status === 'PACKAGING' && <button type="button" className="btn btn-primary" disabled={busy}
            onClick={() => void submit(`/delivery/orders/${encodeURIComponent(order.orderCode)}/action`,
              { action: 'PICK_UP' }, 'Đã xác nhận nhận kiện.')}>Đã nhận kiện</button>}
          {!isAdmin && order.status === 'SHIPPING' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input aria-label={`Người nhận kiện ${order.orderCode}`} placeholder="Tên người đã nhận kiện"
              value={receivedBy[order.orderCode] ?? ''} maxLength={100}
              onChange={(event) => setReceivedBy((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
            {order.paymentMethod === 'COD' && <input type="number" min={0}
              aria-label={`Tiền COD đã thu ${order.orderCode}`} placeholder="Số tiền COD đã thu (đ)"
              value={codCollected[order.orderCode] ?? ''}
              onChange={(event) => setCodCollected((current) => ({ ...current, [order.orderCode]: event.target.value }))} />}
            <button type="button" className="btn btn-primary" disabled={busy || (receivedBy[order.orderCode] ?? '').trim().length < 2 ||
              order.paymentMethod === 'COD' && (!codCollected[order.orderCode] ||
                Number(codCollected[order.orderCode]) !== (order.codAmountVnd ?? order.totalVnd))}
              onClick={() => void submit(`/delivery/orders/${encodeURIComponent(order.orderCode)}/action`,
                { action: 'DELIVERED', receivedBy: receivedBy[order.orderCode],
                  ...(order.paymentMethod === 'COD' ? { codCollectedVnd: Number(codCollected[order.orderCode]) } : {}) },
                'Đã ghi nhận giao thành công.')}>Giao thành công</button>
            <input aria-label={`Lý do giao thất bại ${order.orderCode}`} placeholder="Lý do giao thất bại"
              value={failureReason[order.orderCode] ?? ''} maxLength={300}
              onChange={(event) => setFailureReason((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
            <button type="button" className="btn btn-outline" disabled={busy || (failureReason[order.orderCode] ?? '').trim().length < 3}
              onClick={() => void submit(`/delivery/orders/${encodeURIComponent(order.orderCode)}/action`,
                { action: 'DELIVERY_FAILED', reason: failureReason[order.orderCode] }, 'Đã ghi nhận giao thất bại.')}>Giao thất bại</button>
          </div>}
          {order.codStatus === 'COLLECTED_BY_CARRIER' && <p>COD đã thu, chờ Admin đối soát về shop.</p>}
        </article>)}
      </div>
    </section>
  </div>;
}
