'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd } from '@handmade/shared-types';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
const MIN_LEAD_DAYS = 3;
function minCompletionDateIso() {
  const date = new Date(Date.now() + 7 * 3_600_000);
  date.setUTCDate(date.getUTCDate() + MIN_LEAD_DAYS);
  return date.toISOString().slice(0, 10);
}
type Quote = { version: number; totalVnd: number; depositVnd: number; validUntil: string; scope: string };
type CraftRequest = { _id: string; customerEmail: string; status: string; details: Record<string, unknown>;
  quotes: Quote[]; depositReportedAt?: string; depositReference?: string; verifiedPaidVnd?: number; orderCode?: string; createdAt: string };

export default function CraftPage() {
  const [session, setSession, ready] = useStaffSession();
  const [items, setItems] = useState<CraftRequest[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const allowed = session && ['admin', 'owner', 'order_staff'].includes(session.user.role);

  async function load() {
    if (!session || !allowed) return;
    const response = await adminFetch(`${API}/craft-requests`, { cache: 'no-store',
      headers: { Authorization: `Bearer ${session.accessToken}` } });
    if (!response.ok) throw new Error('Không thể tải yêu cầu chế tác.');
    setItems(((await response.json()) as { items: CraftRequest[] }).items);
  }
  useEffect(() => { void load().catch((error) => setMessage((error as Error).message)); }, [session]);

  async function quote(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault(); if (!session) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}/craft-requests/${encodeURIComponent(id)}/quote`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({ scope: data.get('scope'), materialsVnd: Number(data.get('materialsVnd')),
          laborVnd: Number(data.get('laborVnd')), goodsVnd: Number(data.get('goodsVnd')),
          shippingFeeVnd: Number(data.get('shippingFeeVnd')),
          validUntil: new Date(String(data.get('validUntil'))).toISOString(),
          estimatedCompletionDate: data.get('estimatedCompletionDate'), includedRevisions: Number(data.get('includedRevisions')) }),
      });
      const result = await response.json() as { message?: string | string[] };
      if (!response.ok) throw new Error(Array.isArray(result.message) ? result.message.join(', ') : result.message ?? 'Không thể gửi báo giá.');
      setMessage('Đã gửi báo giá mới. Khách cần chấp nhận phiên bản này trước khi thanh toán.'); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function reject(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault(); if (!session) return;
    const data = new FormData(event.currentTarget);
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}/craft-requests/${encodeURIComponent(id)}/reject`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({ reason: data.get('reason') }),
      });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Không thể từ chối yêu cầu.');
      setMessage('Đã từ chối và lưu lý do.'); await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function confirmDeposit(id: string) {
    if (!session) return;
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}/craft-requests/${encodeURIComponent(id)}/confirm-deposit`, {
        method: 'POST', headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      const result = await response.json() as { message?: string; orderCode?: string };
      if (!response.ok) throw new Error(result.message ?? 'Không thể xác nhận đã nhận cọc.');
      setMessage(`Đã xác nhận nhận cọc 50% và tạo đơn ${result.orderCode ?? ''} bên Kanban.`);
      await load();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  if (!allowed) return <div className="admin-card" role="alert">Tài khoản không có quyền quản lý chế tác.</div>;
  return <div className="craft-admin"><header className="admin-head"><div><span className="eyebrow">Xưởng handmade</span>
    <h1>Yêu cầu làm riêng</h1><p>Lập báo giá rõ phạm vi, thời hạn, chi phí và khoản trả trước 50%.</p></div></header>
    {message && <div className="admin-card" role="status">{message}</div>}
    {items.length === 0 && <div className="admin-card">Chưa có yêu cầu chế tác.</div>}
    {items.map((item) => { const latest = item.quotes.at(-1); return <article className="admin-card craft-admin-card" key={item._id}>
      <div className="craft-admin-heading"><div><small>{new Date(item.createdAt).toLocaleString('vi-VN')} · {item.customerEmail}</small>
        <h2>{String(item.details.productType ?? 'Sản phẩm làm riêng')}</h2><p>Kích thước: {String(item.details.size ?? '')} · Màu: {Array.isArray(item.details.colors) ? item.details.colors.join(', ') : ''} · Số lượng: {String(item.details.quantity ?? '')}</p>
        {Boolean(item.details.personalization) && <p>Cá nhân hóa: {String(item.details.personalization)}</p>}
        {Boolean(item.details.note) && <p>Ghi chú: {String(item.details.note)}</p>}
        {Boolean(item.details.samplePhotoUrl) && <a href={String(item.details.samplePhotoUrl)} target="_blank" rel="noreferrer">Xem ảnh mẫu</a>}
      </div><strong>{item.status}</strong></div>
      {latest && <div className="craft-admin-last"><strong>Báo giá v{latest.version}: {formatVnd(latest.totalVnd)}</strong><span>Trả trước {formatVnd(latest.depositVnd)} · hết hạn {new Date(latest.validUntil).toLocaleString('vi-VN')}</span></div>}
      {item.status === 'DEPOSIT_PENDING' && (
        <div className="craft-admin-last" style={{ justifyContent: 'space-between', alignItems: 'center', background: item.depositReportedAt ? '#e0f2fe' : '#fef3c7' }}>
          <span>
            {item.depositReportedAt
              ? `Khách đã báo chuyển khoản cọc lúc ${new Date(item.depositReportedAt).toLocaleString('vi-VN')}${item.depositReference ? ` (${item.depositReference})` : ''}.`
              : 'Khách đã chấp nhận báo giá. Đang chờ khách chuyển khoản cọc 50%.'}
          </span>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void confirmDeposit(item._id)}>
            Xác nhận đã nhận cọc 50% &amp; Tạo đơn
          </button>
        </div>
      )}
      {item.orderCode && (
        <div className="craft-admin-last" style={{ justifyContent: 'space-between', alignItems: 'center', background: '#e6f4ee' }}>
          <span>Đã nhận cọc {formatVnd(item.verifiedPaidVnd ?? 0)} · Đang chế tác · Mã đơn: <strong>{item.orderCode}</strong></span>
          <a className="btn btn-outline" href="/orders">Mở Kanban đơn hàng</a>
        </div>
      )}
      {['REQUESTED', 'QUOTED', 'EXPIRED', 'DEPOSIT_PENDING'].includes(item.status) && <form className="craft-admin-form" onSubmit={(event) => void quote(event, item._id)}>
        <label className="craft-wide">Phạm vi công việc<textarea name="scope" minLength={10} maxLength={1500} required placeholder="Mô tả sản phẩm, vật liệu, kích thước, những gì đã bao gồm" /></label>
        <label>Giá nguyên liệu dự kiến<input name="materialsVnd" type="number" min={0} step={1} required /></label>
        <label>Giá công dự kiến<input name="laborVnd" type="number" min={0} step={1} required /></label>
        <label>Giá sản phẩm<input name="goodsVnd" type="number" min={1} step={1} required /></label>
        <label>Phí giao hàng<input name="shippingFeeVnd" type="number" min={0} step={1} required /></label>
        <label>Hiệu lực đến<input name="validUntil" type="datetime-local" required /></label>
        <label>Dự kiến hoàn thành (tối thiểu sau {MIN_LEAD_DAYS} ngày)<input name="estimatedCompletionDate" type="date" min={minCompletionDateIso()} required /></label>
        <label>Số lần chỉnh mẫu đã gồm<input name="includedRevisions" type="number" min={0} max={10} defaultValue={1} required /></label>
        <button className="btn btn-primary" disabled={busy}>Gửi báo giá mới</button>
      </form>}
      {['REQUESTED', 'QUOTED', 'EXPIRED'].includes(item.status) && <form className="craft-admin-reject" onSubmit={(event) => void reject(event, item._id)}>
        <label>Lý do từ chối yêu cầu<input name="reason" minLength={10} maxLength={500} required placeholder="Ví dụ: chưa có nguyên liệu phù hợp" /></label>
        <button className="btn btn-outline" disabled={busy}>Từ chối</button>
      </form>}
    </article>; })}
  </div>;
}
