'use client';

import React, { useEffect, useState } from 'react';
import type { AuthSession, SupportTicket } from '@handmade/shared-types';
import { StaffLogin } from '@/features/staff-login';
import { adminFetch } from '@/features/admin-session';
import { useStaffSession } from '@/features/use-staff-session';

const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
export default function SupportPage() {
  const [session, setSession, sessionReady] = useStaffSession();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [error, setError] = useState('');
  async function refresh(token: string) {
    try { const response = await adminFetch(`${api}/support/tickets`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
      if (!response.ok) throw new Error(`Không thể tải phiếu hỗ trợ (HTTP ${response.status})`);
      setTickets(await response.json());
    } catch (reason) { setError((reason as Error).message); }
  }
  useEffect(() => { if (session) void refresh(session.accessToken); }, [session]);
  async function changeStatus(id: string, status: SupportTicket['status']) {
    if (!session) return;
    try { const response = await adminFetch(`${api}/support/tickets/${id}`, { method: 'PATCH',
      headers: { Authorization: `Bearer ${session.accessToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) });
      if (!response.ok) throw new Error(`Cập nhật thất bại (HTTP ${response.status})`);
      await refresh(session.accessToken);
    } catch (reason) { setError((reason as Error).message); }
  }
  if (!sessionReady) return <div className="admin-card" role="status">Đang khôi phục phiên quản trị...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  return <div><div className="admin-head"><div><span className="eyebrow">Chăm sóc khách hàng</span><h1>Phiếu hỗ trợ</h1></div></div>
    {error && <p role="alert">{error}</p>}
    {tickets.length === 0 && <p>Chưa có phiếu hỗ trợ.</p>}
    {tickets.map((ticket) => <section className="admin-card" key={ticket.id} style={{ marginBottom: 16, padding: 20 }}>
      <h2>{ticket.subject}</h2><p><strong>{ticket.name}</strong> · {ticket.email} · {ticket.type} · {ticket.orderCode || 'Không có mã đơn'}</p>
      <p style={{ whiteSpace: 'pre-wrap' }}>{ticket.message}</p><small>{new Date(ticket.createdAt).toLocaleString('vi-VN')}</small>
      <label className="field">Trạng thái<select value={ticket.status} onChange={(event) => void changeStatus(ticket.id, event.target.value as SupportTicket['status'])}>
        <option value="OPEN">Mới</option><option value="IN_PROGRESS">Đang xử lý</option><option value="RESOLVED">Đã giải quyết</option><option value="CLOSED">Đã đóng</option>
      </select></label>
    </section>)}
  </div>;
}
