'use client';

import React, { useEffect, useState } from 'react';
import type { AuthSession, ReturnRequest } from '@handmade/shared-types';
import { adminFetch, getAdminSession, saveAdminSession } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export default function ReturnsPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [requests, setRequests] = useState<ReturnRequest[]>([]);
  const [message, setMessage] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [restocks, setRestocks] = useState<Record<string, boolean>>({});

  useEffect(() => { setSession(getAdminSession()); }, []);
  useEffect(() => {
    if (!session || session.user.role !== 'admin') return;
    void load();
  }, [session]);

  async function load() {
    const response = await adminFetch(`${API_BASE}/returns`, { headers: { Authorization: `Bearer ${session?.accessToken}` } });
    if (response.ok) setRequests(((await response.json()) as { items: ReturnRequest[] }).items);
    else setMessage('Không thể tải yêu cầu sau bán.');
  }

  async function review(id: string, status: 'APPROVED' | 'REJECTED' | 'ITEM_RECEIVED' | 'REFUNDED') {
    const note = notes[id]?.trim();
    const body = { status, ...(status === 'REJECTED' ? { rejectionReason: note } : {}),
      ...(status === 'ITEM_RECEIVED' ? { restock: restocks[id] ?? false } : {}),
      ...(status === 'REFUNDED' ? { refundReference: note, refundAmountVnd: Number(amounts[id]) } : {}) };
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
  return <main className="admin-card">
    <h1>Đổi trả &amp; hoàn tiền</h1>
    {message && <p role="status">{message}</p>}
    {requests.length === 0 && <p>Chưa có yêu cầu sau bán.</p>}
    {requests.map((item) => <article key={item.id} className="admin-card" style={{ marginBlock: '16px' }}>
      <h2>{item.orderCode} · {item.kind} · {item.status}</h2>
      <p>{item.reason}: {item.detail}</p>
      <p>Sản phẩm: {item.items.map((line) => `${line.productSlug} × ${line.quantity}`).join(', ')}</p>
      {item.photoUrls.map((url) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">Ảnh bằng chứng</a>)}
      <label className="field">Lý do từ chối hoặc mã tham chiếu hoàn tiền
        <input value={notes[item.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} />
      </label>
      <label className="field">Số tiền hoàn (VND)
        <input type="number" min="1" step="1" value={amounts[item.id] ?? ''} onChange={(event) =>
          setAmounts((current) => ({ ...current, [item.id]: event.target.value }))} />
      </label>
      <label className="field"><input type="checkbox" checked={restocks[item.id] ?? false} onChange={(event) =>
        setRestocks((current) => ({ ...current, [item.id]: event.target.checked }))} /> Nhập lại hàng về kho khi đã nhận</label>
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
        {item.status === 'PENDING' && <>
          <button className="mini-btn" type="button" onClick={() => review(item.id, 'APPROVED')}>Duyệt</button>
          <button className="mini-btn" type="button" disabled={(notes[item.id] ?? '').trim().length < 10}
            onClick={() => review(item.id, 'REJECTED')}>Từ chối</button></>}
        {item.status === 'APPROVED' && <button className="mini-btn" type="button" onClick={() => review(item.id, 'ITEM_RECEIVED')}>
          Đã nhận hàng hoàn</button>}
        {['PENDING_REFUND', 'ITEM_RECEIVED', 'APPROVED'].includes(item.status) && <button className="mini-btn" type="button"
          disabled={(notes[item.id] ?? '').trim().length < 5 || !Number(amounts[item.id])}
          onClick={() => review(item.id, 'REFUNDED')}>Xác nhận đã hoàn tiền</button>}
      </div>
      <ol>{item.auditTrail.map((step, index) => <li key={index}>{new Date(step.at).toLocaleString('vi-VN')}: {step.from ?? 'Mới'} → {step.to} ({step.actorRole})</li>)}</ol>
    </article>)}
  </main>;
}
