'use client';

import React, { useState } from 'react';
import {
  formatVnd,
  type CraftingAssignment,
  type OrderAnalyticsResponse,
  type OrderDetail,
  type OrderStatus,
  type ReviewSummary,
  type UserProfile,
} from '@handmade/shared-types';

export interface AdminOrdersManagerProps {
  staffMode?: boolean;
  onCreateShipment?: (orderCode: string, parcel: { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number; manualTrackingNumber?: string }) => Promise<void> | void;
  onPrintShipmentLabel?: (orderCode: string) => Promise<void> | void;
  orders: OrderDetail[];
  reviews?: ReviewSummary[];
  users?: UserProfile[];
  analytics?: OrderAnalyticsResponse | null;
  onUpdateOrderStatus: (
    orderCode: string,
    nextStatus: OrderStatus,
    extra?: { note?: string; craftingAssignedTo?: CraftingAssignment; trackingNumber?: string;
      carrierCode?: 'STANDARD' | 'EXPRESS'; deliveryFailureReason?: string; restockReturnedItems?: boolean;
      redeliveryScheduledFor?: string; redeliveryCustomerConfirmed?: boolean; redeliveryFeeVnd?: number;
      returnReceivedConfirmed?: boolean; returnReceiptNote?: string },
  ) => Promise<void> | void;
  onReplyReview?: (reviewId: string, replyText: string) => Promise<void> | void;
  onSyncRatings?: () => Promise<void> | void;
  onReconcilePayment?: (orderCode: string) => Promise<void> | void;
  onUpdateCodStatus?: (orderCode: string, status: 'COLLECTED_BY_CARRIER' | 'REMITTED_TO_SHOP' | 'FAILED',
    details?: { collectedVnd?: number; feeVnd?: number; remittedVnd?: number; reconciliationReference?: string }) => Promise<void> | void;
}

const KANBAN_COLUMNS: Array<{
  status: OrderStatus;
  title: string;
  accent: string;
  nextStatus?: OrderStatus;
  nextLabel?: string;
}> = [
  { status: 'PENDING', title: '1. Chờ xác nhận', accent: '#f59e0b', nextStatus: 'CONFIRMED', nextLabel: 'Xác nhận →' },
  { status: 'CONFIRMED', title: '2. Đã xác nhận', accent: '#3b82f6', nextStatus: 'CRAFTING', nextLabel: 'Gán thợ móc →' },
  { status: 'CRAFTING', title: '3. Đang móc len', accent: '#ec6847', nextStatus: 'PACKAGING', nextLabel: 'Chuyển QC →' },
  { status: 'PACKAGING', title: '4. Kiểm định QC', accent: '#8b5cf6', nextStatus: 'SHIPPING', nextLabel: 'Giao hàng →' },
  { status: 'SHIPPING', title: '5. Đang vận chuyển', accent: '#0ea5e9', nextStatus: 'DELIVERED', nextLabel: 'Đã giao →' },
  { status: 'DELIVERED', title: '6. Đã giao khách', accent: '#16a34a', nextStatus: 'COMPLETED', nextLabel: 'Hoàn thành →' },
  { status: 'COMPLETED', title: '7. Hoàn thành', accent: '#16a34a' },
];

export function AdminOrdersManager({
  staffMode = false,
  orders,
  reviews = [],
  users = [],
  analytics = null,
  onUpdateOrderStatus,
  onCreateShipment,
  onPrintShipmentLabel,
  onReplyReview,
  onSyncRatings,
  onReconcilePayment,
  onUpdateCodStatus,
}: AdminOrdersManagerProps) {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [viewMode, setViewMode] = useState<'table' | 'kanban'>('table');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [selectedArtisans, setSelectedArtisans] = useState<Record<string, string>>({});
  const [completionDates, setCompletionDates] = useState<Record<string, string>>({});
  const [trackingNumbers, setTrackingNumbers] = useState<Record<string, string>>({});
  const [parcels, setParcels] = useState<Record<string, { weightGrams: number; lengthCm: number; widthCm: number; heightCm: number }>>({});
  const [carrierCodes, setCarrierCodes] = useState<Record<string, 'STANDARD' | 'EXPRESS'>>({});
  const [deliveryFailureReasons, setDeliveryFailureReasons] = useState<Record<string, string>>({});
  const [redeliveryDates, setRedeliveryDates] = useState<Record<string, string>>({});
  const [redeliveryConfirmed, setRedeliveryConfirmed] = useState<Record<string, boolean>>({});
  const [redeliveryFees, setRedeliveryFees] = useState<Record<string, string>>({});
  const [returnReceived, setReturnReceived] = useState<Record<string, boolean>>({});
  const [returnReceiptNotes, setReturnReceiptNotes] = useState<Record<string, string>>({});
  const [codCollected, setCodCollected] = useState<Record<string, string>>({});
  const [codFees, setCodFees] = useState<Record<string, string>>({});
  const [codRemitted, setCodRemitted] = useState<Record<string, string>>({});
  const [codReferences, setCodReferences] = useState<Record<string, string>>({});
  const artisans = users.filter(({ role, status }) => role === 'artisan' && status === 'active');

  function confirmedActions(order: OrderDetail) {
    if (!order.items.some((item) => item.customOptions && Object.keys(item.customOptions).length)) {
      return <button type="button" className="mini-btn" onClick={() =>
        onUpdateOrderStatus(order.orderCode, 'PACKAGING')}>Chuyển đóng gói</button>;
    }
    if (staffMode) return <small className="muted">Chờ quản trị viên phân công thợ.</small>;
    const artisan = artisans.find(({ id }) => id === selectedArtisans[order.orderCode]);
    return (
      <div className="field">
        <label>Thợ phụ trách
          <select value={artisan?.id ?? ''} onChange={(event) => setSelectedArtisans((current) => ({
            ...current, [order.orderCode]: event.target.value,
          }))}>
            <option value="">Chọn thợ</option>
            {artisans.map(({ id, fullName }) => <option key={id} value={id}>{fullName}</option>)}
          </select>
        </label>
        <label>Ngày dự kiến
          <input type="date" value={completionDates[order.orderCode] ?? ''} onChange={(event) =>
            setCompletionDates((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
        </label>
        <button type="button" className="mini-btn" disabled={!artisan} onClick={() => {
          if (!artisan) return;
          void onUpdateOrderStatus(order.orderCode, 'CRAFTING', {
            craftingAssignedTo: {
              artisanId: artisan.id, artisanName: artisan.fullName,
              estimatedCompletionDate: completionDates[order.orderCode] || undefined,
            },
          });
        }}>Gán thợ móc</button>
      </div>
    );
  }

  function shippingActions(order: OrderDetail) {
    const trackingNumber = trackingNumbers[order.orderCode]?.trim() || order.trackingNumber || order.shipping?.trackingNumber || '';
    const isRetry = order.status === 'DELIVERY_FAILED';
    const scheduledDate = redeliveryDates[order.orderCode];
    const scheduledMs = scheduledDate ? Date.parse(scheduledDate) : NaN;
    const scheduledFor = Number.isFinite(scheduledMs) ? new Date(scheduledMs).toISOString() : undefined;
    const feeVnd = Number(redeliveryFees[order.orderCode] ?? '0');
    const parcel = parcels[order.orderCode] ?? { weightGrams: 500, lengthCm: 20, widthCm: 15, heightCm: 10 };
    return (
      <div className="field">
        {onCreateShipment && order.status === 'PACKAGING' && <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(['weightGrams', 'lengthCm', 'widthCm', 'heightCm'] as const).map((key) =>
              <label key={key}>{key === 'weightGrams' ? 'Khối lượng (g)' : `${key.replace('Cm', '')} (cm)`}
                <input type="number" min="1" value={parcel[key]} style={{ width: 90 }} onChange={(event) =>
                  setParcels((current) => ({ ...current, [order.orderCode]: { ...parcel, [key]: Number(event.target.value) } }))} /></label>)}
          </div>
          <button type="button" className="mini-btn" onClick={() => void onCreateShipment(order.orderCode,
            { ...parcel, manualTrackingNumber: trackingNumber || undefined })}>Tạo vận đơn GHN</button>
        </>}
        <label>Đơn vị/Gói vận chuyển
          <select value={carrierCodes[order.orderCode] ?? order.shipping?.carrierCode ?? 'STANDARD'} onChange={(event) =>
            setCarrierCodes((current) => ({ ...current, [order.orderCode]: event.target.value as 'STANDARD' | 'EXPRESS' }))}>
            <option value="STANDARD">Mây & Len · Tiêu chuẩn</option>
            <option value="EXPRESS">Mây & Len · Giao nhanh</option>
          </select>
        </label>
        <label>Mã vận đơn
          <input value={trackingNumbers[order.orderCode] ?? ''} maxLength={80} onChange={(event) =>
            setTrackingNumbers((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
        </label>
        {isRetry && <>
          <p className="muted">Đã giao {order.shipping?.deliveryAttempts ?? 1}/3 lần. Chỉ được giao lại 2 lần sau lần đầu.</p>
          <label>Lịch giao lại đã hẹn với khách
            <input type="datetime-local" value={redeliveryDates[order.orderCode] ?? ''} onChange={(event) =>
              setRedeliveryDates((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
          </label>
          <label>Phí giao lại đã báo khách (đ, nếu có)
            <input type="number" min="0" step="1" value={redeliveryFees[order.orderCode] ?? '0'} onChange={(event) =>
              setRedeliveryFees((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
          </label>
          <small className="muted">Phí này ghi nhận để đối soát riêng; không tự cộng vào tiền COD của đơn gốc.</small>
          <label><input type="checkbox" checked={redeliveryConfirmed[order.orderCode] ?? false}
            onChange={(event) => setRedeliveryConfirmed((current) => ({ ...current, [order.orderCode]: event.target.checked }))} />
            Khách đã đồng ý lịch hẹn và phí trên</label>
        </>}
        <button type="button" className="mini-btn" disabled={trackingNumber.length < 3 ||
          isRetry && ((order.shipping?.deliveryAttempts ?? 1) >= 3 || !redeliveryConfirmed[order.orderCode] ||
            !scheduledFor || new Date(scheduledFor).getTime() <= Date.now() || !Number.isSafeInteger(feeVnd) || feeVnd < 0)} onClick={() =>
          onUpdateOrderStatus(order.orderCode, 'SHIPPING', { trackingNumber,
            carrierCode: carrierCodes[order.orderCode] ?? order.shipping?.carrierCode ?? 'STANDARD',
            ...(isRetry ? { redeliveryScheduledFor: scheduledFor, redeliveryCustomerConfirmed: true,
              redeliveryFeeVnd: feeVnd } : {}) })}>{isRetry ? 'Xác nhận giao lại' : 'Giao hàng'}</button>
      </div>
    );
  }

  const visibleOrders = orders.filter((order) =>
    statusFilter ? order.status === statusFilter : true,
  );

  return (
    <div style={{ display: 'grid', gap: '24px' }}>
      <section className="admin-card">
        <div className="admin-card-head">
          <h2>Quản lý đơn hàng COD ({visibleOrders.length})</h2>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className={viewMode === 'table' ? 'btn btn-primary' : 'mini-btn'}
              onClick={() => setViewMode('table')}
            >
              Dạng bảng
            </button>
            <button
              type="button"
              className={viewMode === 'kanban' ? 'btn btn-primary' : 'mini-btn'}
              onClick={() => setViewMode('kanban')}
            >
              Kanban Xưởng (7 trạng thái)
            </button>
            <select
              className="admin-search"
              aria-label="Lọc trạng thái đơn hàng"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{ width: '210px' }}
            >
            <option value="">Tất cả trạng thái</option>
            <option value="PENDING">PENDING (Chờ xác nhận)</option>
            <option value="CONFIRMED">CONFIRMED (Đã xác nhận)</option>
            <option value="CRAFTING">CRAFTING (Thợ đang móc)</option>
            <option value="PACKAGING">PACKAGING (QC &amp; Đóng gói)</option>
            <option value="SHIPPING">SHIPPING (Đang giao)</option>
            <option value="DELIVERED">DELIVERED (Đã giao)</option>
            <option value="DELIVERY_FAILED">DELIVERY_FAILED (Giao thất bại)</option>
            <option value="RETURNED">RETURNED (Hoàn hàng)</option>
            <option value="COMPLETED">COMPLETED (Hoàn thành)</option>
              <option value="CANCELLED">CANCELLED (Đã hủy)</option>
            </select>
          </div>
        </div>

        {viewMode === 'kanban' ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, minmax(230px, 1fr))',
              gap: '12px',
              padding: '0 20px 20px',
              overflowX: 'auto',
            }}
          >
            {KANBAN_COLUMNS.map((col) => {
              const colOrders = visibleOrders.filter((o) => o.status === col.status);
              return (
                <div
                  key={col.status}
                  style={{
                    background: '#f8fafc',
                    borderRadius: '14px',
                    border: '1px solid var(--line)',
                    borderTop: `4px solid ${col.accent}`,
                    padding: '12px',
                    display: 'grid',
                    gap: '10px',
                    alignContent: 'start',
                    minHeight: '260px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '.88rem' }}>{col.title}</strong>
                    <span className="status done">{colOrders.length}</span>
                  </div>
                  {colOrders.length === 0 ? (
                    <span className="muted" style={{ fontSize: '.78rem' }}>
                      Trống
                    </span>
                  ) : (
                    colOrders.map((order) => {
                      const customItems = order.items.filter(
                        (it) => it.customOptions && Object.values(it.customOptions).some(Boolean),
                      );
                      return (
                        <article
                          key={order.orderCode}
                          style={{
                            background: '#fff',
                            borderRadius: '12px',
                            border: '1px solid var(--line)',
                            padding: '10px 12px',
                            display: 'grid',
                            gap: '6px',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                            <strong style={{ fontSize: '.84rem' }}>{order.orderCode}</strong>
                            <span style={{ fontSize: '.74rem', fontWeight: 700, color: '#1b365d' }}>
                              {order.paymentMethod}
                            </span>
                          </div>
                          <div className="muted" style={{ fontSize: '.8rem' }}>
                            {order.shippingAddress.recipientName} • {order.shippingAddress.city}
                          </div>
                          <div className="money" style={{ fontWeight: 800, fontSize: '.9rem' }}>
                            {formatVnd(order.totalVnd)}
                          </div>
                          {order.craftingAssignedTo ? (
                            <div
                              style={{
                                fontSize: '.75rem',
                                padding: '4px 8px',
                                borderRadius: '8px',
                                background: '#fff7ed',
                                color: '#9a3412',
                              }}
                            >
                              Thợ phụ trách: <strong>{order.craftingAssignedTo.artisanName}</strong>
                            </div>
                          ) : null}
                          {customItems.length > 0 ? (
                            <div
                              style={{
                                fontSize: '.74rem',
                                padding: '4px 8px',
                                borderRadius: '8px',
                                background: '#f0f5ff',
                                color: '#1e3a8a',
                              }}
                            >
                              Cá nhân hóa:{' '}
                              {customItems
                                .map((it) => it.customOptions?.engravedName || it.customOptions?.note)
                                .filter(Boolean)
                                .join(', ')}
                            </div>
                          ) : null}
                          {order.status === 'CONFIRMED' ? confirmedActions(order) : order.status === 'PACKAGING'
                            ? shippingActions(order) : col.nextStatus &&
                            (!staffMode || ['CONFIRMED', 'PACKAGING', 'SHIPPING', 'DELIVERED'].includes(col.nextStatus)) &&
                            !(order.status === 'PENDING' && order.paymentMethod === 'VNPAY_QR') ? (
                            <button
                              type="button"
                              className="mini-btn"
                              style={{ width: '100%', marginTop: '2px' }}
                              onClick={() =>
                                onUpdateOrderStatus(
                                  order.orderCode,
                                  col.nextStatus!,
                                )
                              }
                            >
                              {col.nextLabel}
                            </button>
                          ) : null}
                        </article>
                      );
                    })
                  )}
                </div>
              );
            })}
          </div>
        ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã đơn</th>
                <th>Khách hàng</th>
                <th>Tổng tiền</th>
                <th>Thanh toán</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {visibleOrders.map((order) => (
                <tr key={order.orderCode}>
                  <td>
                    <strong>{order.orderCode}</strong>
                  </td>
                  <td>
                    {order.shippingAddress.recipientName} • {order.shippingAddress.city}
                  </td>
                  <td className="money">{formatVnd(order.totalVnd)}</td>
                  <td>{order.paymentMethod}{order.paymentMethod === 'COD' && <small style={{ display: 'block' }}>
                    COD: {order.codStatus ?? 'PENDING_COLLECTION'} · {formatVnd(order.codAmountVnd ?? order.totalVnd)}
                  </small>}</td>
                  <td>
                    <span
                      className={`status ${
                        order.status === 'PENDING' ? 'pending' : 'done'
                      }`}
                    >
                      {order.status}
                    </span>
                  </td>
                  <td>
                    <div className="table-actions">
                      {order.status === 'PENDING' ? (
                        <>
                          {order.paymentMethod === 'VNPAY_QR' && order.paymentStatus === 'PENDING' && onReconcilePayment ? <button
                            type="button" className="mini-btn" onClick={() => { void onReconcilePayment(order.orderCode); }}
                          >Đối soát VNPAY</button> : null}
                          {order.paymentMethod === 'COD' && <button
                            type="button"
                            className="mini-btn"
                            onClick={() => onUpdateOrderStatus(order.orderCode, 'CONFIRMED')}
                          >
                            Xác nhận đơn
                          </button>}
                          {!staffMode && (order.paymentMethod === 'COD' || order.paymentStatus === 'FAILED') && <button
                            type="button"
                            className="mini-btn"
                            onClick={() => onUpdateOrderStatus(order.orderCode, 'CANCELLED')}
                          >
                            Hủy &amp; Hoàn kho
                          </button>}
                        </>
                      ) : null}
                      {order.status === 'CONFIRMED' ? confirmedActions(order) : null}
                      {order.status === 'CRAFTING' ? (
                        <button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            onUpdateOrderStatus(order.orderCode, 'PACKAGING', {
                              note: 'Hoàn tất chế tác, chuyển QC & đóng hộp',
                            })
                          }
                        >
                          Đóng gói (QC)
                        </button>
                      ) : null}
                      {order.status === 'PACKAGING' ? (
                        shippingActions(order)
                      ) : null}
                      {order.status === 'SHIPPING' ? (
                        <><button
                          type="button"
                          className="mini-btn"
                          onClick={() =>
                            onUpdateOrderStatus(order.orderCode, 'DELIVERED', {
                              note: 'Giao thành công tới khách hàng',
                            })
                          }
                        >
                          Đã giao
                        </button>{!staffMode && <><label>Lý do giao thất bại
                          <input value={deliveryFailureReasons[order.orderCode] ?? ''} onChange={(event) =>
                            setDeliveryFailureReasons((current) => ({ ...current, [order.orderCode]: event.target.value }))} />
                        </label><button type="button" className="mini-btn"
                          disabled={(deliveryFailureReasons[order.orderCode] ?? '').trim().length < 3}
                          onClick={() => onUpdateOrderStatus(order.orderCode, 'DELIVERY_FAILED', {
                            deliveryFailureReason: deliveryFailureReasons[order.orderCode] })}>Giao thất bại</button></>}</>
                      ) : null}
                      {order.shipping?.carrierCode === 'GHN' && onPrintShipmentLabel &&
                        <button type="button" className="mini-btn" onClick={() => void onPrintShipmentLabel(order.orderCode)}>In nhãn GHN</button>}
                      {!staffMode && order.status === 'DELIVERY_FAILED' && <>
                        {shippingActions(order)}
                        <label><input type="checkbox" checked={returnReceived[order.orderCode] ?? false}
                          onChange={(event) => setReturnReceived((current) => ({ ...current,
                            [order.orderCode]: event.target.checked }))} /> Đã nhận lại kiện hàng</label>
                        <label>Tình trạng hàng khi nhận lại
                          <input value={returnReceiptNotes[order.orderCode] ?? ''} maxLength={300}
                            placeholder="Ghi rõ tình trạng kiện và sản phẩm"
                            onChange={(event) => setReturnReceiptNotes((current) => ({ ...current,
                              [order.orderCode]: event.target.value }))} />
                        </label>
                        <button type="button" className="mini-btn"
                          disabled={!returnReceived[order.orderCode] || (returnReceiptNotes[order.orderCode] ?? '').trim().length < 10}
                          onClick={() => onUpdateOrderStatus(order.orderCode, 'RETURNED', {
                            returnReceivedConfirmed: true, returnReceiptNote: returnReceiptNotes[order.orderCode]?.trim(),
                            restockReturnedItems: false })}>Xác nhận hoàn hàng, chờ kiểm kho</button>
                      </>}
                      {order.paymentMethod === 'COD' && order.status === 'DELIVERED' && order.codStatus === 'PENDING_COLLECTION' && onUpdateCodStatus &&
                        <div className="field"><label>Số COD đã thu từ khách
                          <input type="number" min="0" step="1" value={codCollected[order.orderCode] ?? ''} onChange={(event) =>
                            setCodCollected((current) => ({ ...current, [order.orderCode]: event.target.value }))} /></label>
                          <button type="button" className="mini-btn" disabled={Number(codCollected[order.orderCode]) !== order.codAmountVnd}
                            onClick={() => onUpdateCodStatus(order.orderCode, 'COLLECTED_BY_CARRIER',
                              { collectedVnd: Number(codCollected[order.orderCode]) })}>Xác nhận COD đã thu</button></div>}
                      {order.paymentMethod === 'COD' && order.codStatus === 'COLLECTED_BY_CARRIER' && onUpdateCodStatus &&
                        <div className="field"><label>Phí khấu trừ
                          <input type="number" min="0" step="1" value={codFees[order.orderCode] ?? ''} onChange={(event) =>
                            setCodFees((current) => ({ ...current, [order.orderCode]: event.target.value }))} /></label>
                          <label>Số thực chuyển về shop
                            <input type="number" min="0" step="1" value={codRemitted[order.orderCode] ?? ''} onChange={(event) =>
                              setCodRemitted((current) => ({ ...current, [order.orderCode]: event.target.value }))} /></label>
                          <label>Mã đối soát
                            <input value={codReferences[order.orderCode] ?? ''} onChange={(event) =>
                              setCodReferences((current) => ({ ...current, [order.orderCode]: event.target.value }))} /></label>
                          <button type="button" className="mini-btn" disabled={!codFees[order.orderCode] || !codRemitted[order.orderCode] ||
                            (codReferences[order.orderCode] ?? '').trim().length < 5}
                            onClick={() => onUpdateCodStatus(order.orderCode, 'REMITTED_TO_SHOP', {
                              feeVnd: Number(codFees[order.orderCode]), remittedVnd: Number(codRemitted[order.orderCode]),
                              reconciliationReference: codReferences[order.orderCode]?.trim(),
                            })}>Ghi nhận đối soát COD</button></div>}
                      {!staffMode && order.status === 'DELIVERED' ? (
                        <button type="button" className="mini-btn" disabled={order.paymentMethod === 'COD' && order.codStatus !== 'REMITTED_TO_SHOP'} onClick={() =>
                          onUpdateOrderStatus(order.orderCode, 'COMPLETED')}>Hoàn thành</button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>

      {analytics ? (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Báo cáo Aggregation Pipeline (MongoDB Chương 4)</h2>
            {onSyncRatings ? (
              <button type="button" className="mini-btn" onClick={() => void onSyncRatings()}>
                Đồng bộ Rating ($merge)
              </button>
            ) : null}
          </div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: '16px',
            }}
          >
            <div>
              <h3 style={{ fontSize: '.95rem', marginBottom: '8px' }}>1. Doanh thu &amp; AOV theo tháng</h3>
              {analytics.monthlyRevenue.length === 0 ? (
                <p className="muted">Chưa có dữ liệu doanh thu.</p>
              ) : (
                <ul style={{ paddingLeft: '18px', fontSize: '.86rem' }}>
                  {analytics.monthlyRevenue.map((row) => (
                    <li key={row.month}>
                      <strong>{row.month}</strong>: {formatVnd(row.totalRevenueVnd)} ({row.totalOrders} đơn • AOV{' '}
                      {formatVnd(row.averageOrderValueVnd)})
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 style={{ fontSize: '.95rem', marginBottom: '8px' }}>2. Top 5 cuộn len bán chạy</h3>
              {analytics.topYarns.length === 0 ? (
                <p className="muted">Chưa có đơn hàng nhóm len.</p>
              ) : (
                <ul style={{ paddingLeft: '18px', fontSize: '.86rem' }}>
                  {analytics.topYarns.map((row) => (
                    <li key={row.sku}>
                      <strong>{row.productName}</strong> ({row.sku}): {row.totalQuantitySold} cuộn •{' '}
                      {formatVnd(row.totalSalesValueVnd)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3 style={{ fontSize: '.95rem', marginBottom: '8px' }}>3. Tỷ lệ đơn Custom vs Mua sẵn ($facet)</h3>
              {analytics.customOrderRatio.length === 0 ? (
                <p className="muted">Chưa có dữ liệu phân loại đơn.</p>
              ) : (
                <ul style={{ paddingLeft: '18px', fontSize: '.86rem' }}>
                  {analytics.customOrderRatio.map((row) => (
                    <li key={row.orderType}>
                      <strong>{row.orderType}</strong>: {row.orderCount} đơn ({row.percentageOfOrders}%) •{' '}
                      {formatVnd(row.totalRevenueVnd)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      ) : null}

      {reviews.length > 0 ? (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Quản lý đánh giá sản phẩm ({reviews.length})</h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Khách hàng</th>
                  <th>Sản phẩm</th>
                  <th>Số sao</th>
                  <th>Nội dung</th>
                  <th>Phản hồi của tiệm</th>
                </tr>
              </thead>
              <tbody>
                {reviews.map((review) => (
                  <tr key={review.id}>
                    <td>
                      <strong>{review.authorName}</strong>
                    </td>
                    <td>{review.productName}</td>
                    <td>{'★'.repeat(review.rating)}</td>
                    <td>{review.comment}</td>
                    <td>
                      {review.reply ? (
                        <span>{review.reply}</span>
                      ) : onReplyReview ? (
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <input
                            aria-label={`Phản hồi đánh giá ${review.id}`}
                            placeholder="Cảm ơn bạn..."
                            value={replyDrafts[review.id] ?? ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [review.id]: e.target.value,
                              }))
                            }
                            style={{ padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--line)' }}
                          />
                          <button
                            type="button"
                            className="mini-btn"
                            onClick={() =>
                              onReplyReview(review.id, replyDrafts[review.id] ?? 'Cảm ơn bạn!')
                            }
                          >
                            Gửi
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {users.length > 0 ? (
        <section className="admin-card">
          <div className="admin-card-head">
            <h2>Tài khoản người dùng ({users.length})</h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Họ và tên</th>
                  <th>Email</th>
                  <th>Vai trò</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.fullName}</strong>
                    </td>
                    <td>{user.email}</td>
                    <td>{user.role}</td>
                    <td>{user.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
