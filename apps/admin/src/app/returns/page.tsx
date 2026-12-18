'use client';

import React, { useEffect, useState } from 'react';
import type { AuthSession, ReturnRequest } from '@handmade/shared-types';
import { adminFetch, getAdminSession, saveAdminSession } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
const kindLabels: Record<string, string> = { RETURN_EXCHANGE: 'Đổi hàng', REFUND_ONLY: 'Hoàn tiền', CANCEL_REQUEST: 'Yêu cầu hủy' };
const statusLabels: Record<string, string> = { PENDING: 'Chờ xử lý', APPROVED: 'Đã duyệt', REJECTED: 'Đã từ chối',
  ITEM_RECEIVED: 'Đã nhận hàng hoàn', PENDING_REFUND: 'Chờ hoàn tiền', REFUNDED: 'Đã hoàn tiền', CANCELLED: 'Đã hủy' };

export default function ReturnsPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [message, setMessage] = useState('');
  const [rejectionNotes, setRejectionNotes] = useState<Record<string, string>>({});
  const [refundReferences, setRefundReferences] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [refundEvidence, setRefundEvidence] = useState<Record<string, string>>({});
  const [restocks, setRestocks] = useState<Record<string, boolean>>({});

  useEffect(() => { setSession(getAdminSession()); }, []);
  useEffect(() => {
    if (!session || !['admin', 'owner', 'order_staff'].includes(session.user.role)) return;
    void load();
  }, [session]);

  async function load() {
    const response = await adminFetch(`${API_BASE}/returns`, { headers: { Authorization: `Bearer ${session?.accessToken}` } });
    if (response.ok) setRequests(((await response.json()) as { items: ReturnRequest[] }).items);
    else setMessage('Không thể tải yêu cầu sau bán.');
  }

  async function review(id: string, status: 'APPROVED' | 'REJECTED' | 'ITEM_RECEIVED' | 'REFUNDED') {
    const body = { status, ...(status === 'REJECTED' ? { rejectionReason: rejectionNotes[id]?.trim() } : {}),
      ...(status === 'ITEM_RECEIVED' ? { restock: restocks[id] ?? false } : {}),
      ...(status === 'REFUNDED' ? { refundReference: refundReferences[id]?.trim(), refundAmountVnd: Number(amounts[id]),
        refundEvidenceUrl: refundEvidence[id]?.trim() } : {}) };
    try {
      const response = await adminFetch(`${API_BASE}/returns/${id}/review`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.accessToken}` },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(((await response.json()) as { message?: string }).message ?? 'Không thể cập nhật');
      setMessage(`Đã cập nhật yêu cầu sang ${status}`);
      await load();
    } catch (error) { setMessage((error as Error).message); }
  }

  if (!session) return <StaffLogin onLogin={(next) => { saveAdminSession(next); setSession(next); }} />;
  return <main className="returns-page">
    <header className="admin-head"><div><span className="eyebrow">Chăm sóc sau bán</span>
      <h1>Đổi trả &amp; hoàn tiền</h1><p>Xem yêu cầu của khách và xử lý theo từng bước.</p></div>
      <span className="returns-count">{requests.length} yêu cầu</span>
    </header>
    {message && <div className="admin-card returns-message" role="status">{message}</div>}
    {requests.length === 0 && <div className="admin-card returns-empty">Chưa có yêu cầu sau bán.</div>}
    {requests.map((item) => {
      const canRefund = ['admin', 'owner'].includes(session.user.role) &&
        (item.status === 'PENDING_REFUND' || item.status === 'ITEM_RECEIVED' ||
          item.status === 'APPROVED' && item.kind !== 'RETURN_EXCHANGE');
      const canReject = item.status === 'PENDING' || item.status === 'APPROVED';
      return <article key={item.id} className="admin-card returns-request">
        <div className="returns-request-head"><div><span className="returns-request-kind">{kindLabels[item.kind] ?? item.kind}</span>
          <h2>{item.orderCode}</h2><p className="muted">Tạo lúc {new Date(item.createdAt).toLocaleString('vi-VN')}</p></div>
          <span className="returns-status">{statusLabels[item.status] ?? item.status}</span></div>
        <div className="returns-detail"><p><strong>Lý do:</strong> {item.reason}</p><p>{item.detail}</p>
          <p><strong>Sản phẩm:</strong> {item.items.map((line) => `Dòng ${line.orderLineIndex === undefined ? '?' : line.orderLineIndex + 1} · ${line.variantSku ?? line.productSlug} × ${line.quantity}`).join(', ')}</p>
          {item.photoUrls.map((url, index) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">Xem ảnh bằng chứng {index + 1}</a>)}</div>
        {(canReject || canRefund || item.status === 'APPROVED') && <div className="returns-review">
          <h3>Xử lý yêu cầu</h3>
          {canReject && <label className="field">Lý do từ chối <span className="returns-hint">Chỉ cần nhập khi từ chối · tối thiểu 10 ký tự</span>
            <input value={rejectionNotes[item.id] ?? ''} onChange={(event) => setRejectionNotes((current) => ({ ...current, [item.id]: event.target.value }))} /></label>}
          {item.status === 'APPROVED' && <label className="returns-checkbox"><input type="checkbox" checked={restocks[item.id] ?? false} onChange={(event) =>
            setRestocks((current) => ({ ...current, [item.id]: event.target.checked }))} /> Nhập lại hàng về kho khi đã nhận</label>}
          {canRefund && <div className="returns-refund-fields">
            <label className="field">Mã tham chiếu hoàn tiền<input value={refundReferences[item.id] ?? ''} minLength={5}
              onChange={(event) => setRefundReferences((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
            <label className="field">Số tiền hoàn (VND)<input type="number" min="1" step="1" value={amounts[item.id] ?? ''}
              onChange={(event) => setAmounts((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
            <label className="field returns-wide">Liên kết bằng chứng hoàn tiền (HTTPS)<input type="url" value={refundEvidence[item.id] ?? ''}
              onChange={(event) => setRefundEvidence((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
          </div>}
          <div className="returns-actions">
            {item.status === 'PENDING' && <button className="btn btn-primary" type="button" onClick={() => review(item.id, 'APPROVED')}>Duyệt yêu cầu</button>}
            {item.status === 'APPROVED' && <button className="btn btn-primary" type="button" onClick={() => review(item.id, 'ITEM_RECEIVED')}>Đã nhận hàng hoàn</button>}
            {canReject && <button className="btn btn-outline" type="button" disabled={(rejectionNotes[item.id] ?? '').trim().length < 10}
              onClick={() => review(item.id, 'REJECTED')}>Từ chối</button>}
            {canRefund && <button className="btn btn-outline" type="button"
              disabled={(refundReferences[item.id] ?? '').trim().length < 5 || !Number(amounts[item.id]) || !refundEvidence[item.id]?.startsWith('https://')}
              onClick={() => review(item.id, 'REFUNDED')}>Xác nhận đã hoàn tiền</button>}
          </div>
        </div>}
        <details className="returns-history"><summary>Lịch sử xử lý ({item.auditTrail.length})</summary>
          <ol>{item.auditTrail.map((step, index) => <li key={index}>{new Date(step.at).toLocaleString('vi-VN')}: {statusLabels[step.from ?? ''] ?? 'Mới'} → {statusLabels[step.to] ?? step.to} ({step.actorRole})</li>)}</ol>
        </details>
      </article>;
    })}
  </main>;
}
