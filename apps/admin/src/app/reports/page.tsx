'use client';

import React, { useState } from 'react';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
const localDay = (offsetDays = 0) => new Date(Date.now() + (7 * 3600 + offsetDays * 86400) * 1000).toISOString().slice(0, 10);
const money = (value: number | null | undefined) => value === null || value === undefined
  ? 'Chưa đủ dữ liệu' : `${value.toLocaleString('vi-VN')} ₫`;

type FinanceReport = {
  orderCount: number; orderValueVnd: number; verifiedCollectedVnd: number; refundedVnd: number; recognizedRefundsVnd: number;
  codCollectedVnd: number; codRemittedVnd: number; codAwaitingRemittanceVnd: number;
  recognizedGoodsVnd: number; recognizedShippingVnd: number; netSalesAfterRefundVnd: number;
  costOfGoodsVnd: number | null; contributionBeforeExpensesVnd: number | null;
  operatingProfitVnd: null; missingCostOrders: number; paymentExceptions: number; notes: string[];
};

export default function ReportsPage() {
  const [session, setSession, ready] = useStaffSession();
  const [from, setFrom] = useState(localDay(-30));
  const [to, setTo] = useState(localDay());
  const [paymentMethod, setPaymentMethod] = useState('');
  const [status, setStatus] = useState('');
  const [report, setReport] = useState<FinanceReport | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session) return;
    setBusy(true); setMessage('');
    const query = new URLSearchParams({ from, to });
    if (paymentMethod) query.set('paymentMethod', paymentMethod);
    if (status) query.set('status', status);
    try {
      const response = await adminFetch(`${API}/reports/finance?${query}`, { cache: 'no-store',
        headers: { Authorization: `Bearer ${session.accessToken}` } });
      if (!response.ok) throw new Error('Không thể tải báo cáo tài chính');
      setReport((await response.json()) as FinanceReport);
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  if (!['owner', 'admin'].includes(session.user.role)) return <div className="admin-card" role="alert">Chỉ chủ shop được xem báo cáo tài chính.</div>;
  return <div className="reports-page">
    <header className="admin-head"><div><span className="eyebrow">Tài chính vận hành</span><h1>Báo cáo tiền và giá vốn</h1>
      <p>Chỉ ghi nhận hàng và phí giao của đơn đã hoàn thành. Tiền thực thu, hoàn và COD được trình bày riêng.</p></div></header>
    <form className="admin-card report-filter-form" onSubmit={load}>
      <div className="report-form-head"><h2>Bộ lọc báo cáo</h2><p>Chọn thời gian, phương thức và trạng thái đơn để xem số liệu.</p></div>
      <label className="field">Từ ngày<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} required /></label>
      <label className="field">Đến ngày<input type="date" value={to} onChange={(event) => setTo(event.target.value)} required /></label>
      <label className="field">Phương thức<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
        <option value="">Tất cả</option><option value="COD">COD</option><option value="VNPAY_QR">VNPAY QR</option>
      </select></label>
      <label className="field">Trạng thái<select value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">Tất cả</option>{['PENDING','CONFIRMED','CRAFTING','PACKAGING','SHIPPING','DELIVERED',
          'DELIVERY_FAILED','RETURNED','COMPLETED','CANCELLED'].map((value) => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <div className="report-form-actions"><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Đang tính...' : 'Xem báo cáo'}</button></div>
    </form>
    {message && <div className="admin-card" role="alert">{message}</div>}
    {report && <>
      <section className="admin-card report-result"><h2>Đơn và tiền</h2>
        <div className="kpi-grid">
          <div className="kpi-card"><span className="kpi-label">Số đơn</span><strong className="kpi-value">{report.orderCount}</strong></div>
          <div className="kpi-card"><span className="kpi-label">Giá trị đơn</span><strong className="kpi-value money">{money(report.orderValueVnd)}</strong></div>
          <div className="kpi-card"><span className="kpi-label">Tiền đã xác minh thu</span><strong className="kpi-value money">{money(report.verifiedCollectedVnd)}</strong></div>
          <div className="kpi-card"><span className="kpi-label">Đã hoàn</span><strong className="kpi-value money">{money(report.refundedVnd)}</strong></div>
        </div>
      </section>
      <section className="admin-card report-result"><h2>COD</h2><p>Đã thu từ khách: {money(report.codCollectedVnd)} · Đã chuyển về shop: {money(report.codRemittedVnd)} · Chờ chuyển: {money(report.codAwaitingRemittanceVnd)}</p></section>
      <section className="admin-card report-result"><h2>Doanh thu đã thực hiện và giá vốn</h2>
        <p>Hàng sau giảm giá: {money(report.recognizedGoodsVnd)} · Phí giao thu: {money(report.recognizedShippingVnd)}</p>
        <p>Hoàn tiền thuộc đơn đã hoàn thành: {money(report.recognizedRefundsVnd)}</p>
        <p>Hàng + phí giao − hoàn tiền của đơn đã hoàn thành: <strong>{money(report.netSalesAfterRefundVnd)}</strong></p>
        <p>Giá vốn hàng bán: <strong>{money(report.costOfGoodsVnd)}</strong> · Đơn thiếu giá vốn: {report.missingCostOrders}</p>
        <p>Phần còn lại trước chi phí vận hành: <strong>{money(report.contributionBeforeExpensesVnd)}</strong></p>
        <p>Lợi nhuận quản trị: <strong>Chưa đủ dữ liệu chi phí</strong></p>
        {report.paymentExceptions > 0 && <p role="alert">{report.paymentExceptions} đơn có ngoại lệ thanh toán cần đối soát.</p>}
        <ul>{report.notes.map((note) => <li key={note}>{note}</li>)}</ul>
      </section>
    </>}
  </div>;
}
