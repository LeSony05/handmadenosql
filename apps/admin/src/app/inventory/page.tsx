'use client';

import React, { useEffect, useState } from 'react';
import { adminFetch } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';
import { useStaffSession } from '@/features/use-staff-session';

const API = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';
type Supplier = { _id?: string; id?: string; name: string };
type Receipt = { reference: string; supplierName: string; totalCostVnd: number;
  createdAt: string; lines: Array<{ productSlug: string; variantSku?: string; quantity: number;
    unitCostVnd: number; averageCostVnd: number }> };
type Count = { _id?: string; id?: string; productSlug: string; variantSku?: string;
  expectedAvailable: number; countedAvailable: number; reason: string; status: string; createdAt: string };

export default function InventoryPage() {
  const [session, setSession, ready] = useStaffSession();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [counts, setCounts] = useState<Count[]>([]);
  const [countedAvailable, setCountedAvailable] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [reference, setReference] = useState('');
  const [productSlug, setProductSlug] = useState('');
  const [variantSku, setVariantSku] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unitCostVnd, setUnitCostVnd] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const role = session?.user.role;
  const allowed = role === 'admin' || role === 'owner' || role === 'stock_staff';

  async function load() {
    if (!session || !allowed) return;
    const headers = { Authorization: `Bearer ${session.accessToken}` };
    const [suppliersResponse, receiptsResponse, countsResponse] = await Promise.all([
      adminFetch(`${API}/inventory/suppliers`, { cache: 'no-store', headers }),
      adminFetch(`${API}/inventory/receipts`, { cache: 'no-store', headers }),
      adminFetch(`${API}/inventory/counts`, { cache: 'no-store', headers }),
    ]);
    if (!suppliersResponse.ok || !receiptsResponse.ok || !countsResponse.ok) throw new Error('Không thể tải dữ liệu kho');
    const suppliersData = (await suppliersResponse.json()) as { items: Supplier[] };
    const receiptsData = (await receiptsResponse.json()) as { items: Receipt[] };
    setSuppliers(suppliersData.items);
    setReceipts(receiptsData.items);
    setCounts(((await countsResponse.json()) as { items: Count[] }).items);
    setSupplierId((current) => current || suppliersData.items[0]?._id || suppliersData.items[0]?.id || '');
  }

  useEffect(() => { void load().catch((error) => setMessage((error as Error).message)); }, [session]);

  async function post(path: string, body: object) {
    if (!session) throw new Error('Chưa đăng nhập');
    const response = await adminFetch(`${API}/inventory/${path}`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
      body: JSON.stringify(body) });
    if (!response.ok) {
      const result = (await response.json().catch(() => ({}))) as { message?: string };
      throw new Error(result.message ?? `Thao tác thất bại (HTTP ${response.status})`);
    }
    return response.json();
  }

  async function createSupplier(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      const created = await post('suppliers', { name: supplierName.trim() }) as { id: string };
      await load(); setSupplierId(created.id); setSupplierName('');
      setMessage('Đã tạo nhà cung cấp.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function receive(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await post('receipts', { reference: reference.trim(), supplierId, reason: reason.trim(),
        lines: [{ productSlug: productSlug.trim(), variantSku: variantSku.trim() || undefined,
          quantity: Number(quantity), unitCostVnd: Number(unitCostVnd) }] });
      await load(); setReference(''); setQuantity(''); setUnitCostVnd(''); setReason('');
      setMessage('Đã nhập kho và cập nhật giá vốn bình quân.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function setOpeningCost() {
    setBusy(true); setMessage('');
    try {
      await post('opening-costs', { productSlug: productSlug.trim(), variantSku: variantSku.trim() || undefined,
        unitCostVnd: Number(unitCostVnd), reason: reason.trim() });
      setMessage('Đã ghi giá vốn đầu kỳ. Có thể tạo phiếu nhập.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function proposeCount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      await post('counts', { productSlug: productSlug.trim(), variantSku: variantSku.trim() || undefined,
        countedAvailable: Number(countedAvailable), reason: reason.trim() });
      await load(); setCountedAvailable(''); setMessage('Đã gửi biên bản kiểm kê cho chủ shop duyệt.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  async function decideCount(id: string, approve: boolean) {
    if (!session) return;
    setBusy(true); setMessage('');
    try {
      const response = await adminFetch(`${API}/inventory/counts/${encodeURIComponent(id)}/decision`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({ approve }),
      });
      if (!response.ok) throw new Error(((await response.json()) as { message?: string }).message ?? 'Không thể xử lý kiểm kê');
      await load(); setMessage(approve ? 'Đã duyệt và cập nhật tồn khả dụng.' : 'Đã từ chối biên bản kiểm kê.');
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  if (!ready) return <div className="admin-card" role="status">Đang khôi phục phiên...</div>;
  if (!session) return <StaffLogin onLogin={setSession} />;
  if (!allowed) return <div className="admin-card" role="alert">Tài khoản không có quyền xem kho.</div>;

  return <div className="inventory-page">
    <header className="admin-head"><div><span className="eyebrow">Kho hàng</span>
      <h1>Kho, kiểm kê &amp; giá vốn</h1><p>Phiếu nhập cập nhật tồn và giá vốn bình quân gia quyền theo SKU.</p></div></header>
    {message && <div className="admin-card inventory-message" role="status">{message}</div>}
    <section className="admin-card inventory-card">
      <div className="inventory-section-head"><h2>Nhà cung cấp</h2>
        <p>Thêm đơn vị cung ứng để chọn khi lập phiếu nhập kho.</p></div>
      <form onSubmit={createSupplier} className="inventory-supplier-form">
        <label className="field">Tên nhà cung cấp<input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} minLength={2} required /></label>
        <button className="btn btn-primary" type="submit" disabled={busy}>Thêm nhà cung cấp</button>
      </form>
    </section>
    <section className="admin-card inventory-card">
      <div className="inventory-section-head"><h2>Phiếu nhập kho</h2>
        <p>Hàng tồn cũ cần khai báo giá vốn đầu kỳ một lần trước khi nhập thêm. Mỗi mã phiếu chỉ dùng cho một lần nhập.</p></div>
      <form onSubmit={receive} className="inventory-form">
        <label className="field">Mã phiếu<input value={reference} onChange={(event) => setReference(event.target.value)} minLength={5} required /></label>
        <label className="field">Nhà cung cấp<select value={supplierId} onChange={(event) => setSupplierId(event.target.value)} required>
          <option value="">Chọn nhà cung cấp</option>{suppliers.map((supplier) => <option key={supplier._id ?? supplier.id} value={supplier._id ?? supplier.id}>{supplier.name}</option>)}
        </select></label>
        <label className="field">Slug sản phẩm<input value={productSlug} onChange={(event) => setProductSlug(event.target.value)} required /></label>
        <label className="field">SKU biến thể (nếu có)<input value={variantSku} onChange={(event) => setVariantSku(event.target.value)} /></label>
        <label className="field">Số lượng nhập<input type="number" min="1" step="1" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></label>
        <label className="field">Giá vốn mỗi đơn vị (VND)<input type="number" min="0" step="1" value={unitCostVnd} onChange={(event) => setUnitCostVnd(event.target.value)} required /></label>
        <label className="field inventory-field-wide">Lý do / chứng từ<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={500} required /></label>
        <div className="inventory-form-actions">
          <button className="btn btn-primary" type="submit" disabled={busy || !supplierId}>Ghi phiếu nhập</button>
          {['admin', 'owner'].includes(role ?? '') && <button className="btn btn-outline" type="button" disabled={busy || !productSlug || !unitCostVnd || reason.trim().length < 10}
            onClick={() => void setOpeningCost()}>Ghi giá vốn đầu kỳ cho SKU này</button>}
        </div>
      </form>
    </section>
    <section className="admin-card inventory-card"><div className="inventory-section-head"><h2>Phiếu nhập gần đây</h2></div>
      {receipts.length === 0 ? <p className="inventory-empty">Chưa có phiếu nhập.</p> : <div className="table-wrap inventory-table-wrap"><table className="data-table"><thead><tr>
        <th>Mã phiếu</th><th>Nhà cung cấp</th><th>Ngày</th><th>Giá trị nhập</th><th>Dòng hàng</th>
      </tr></thead><tbody>{receipts.map((receipt) => <tr key={receipt.reference}>
        <td>{receipt.reference}</td><td>{receipt.supplierName}</td><td>{new Date(receipt.createdAt).toLocaleString('vi-VN')}</td>
        <td>{receipt.totalCostVnd.toLocaleString('vi-VN')} ₫</td><td>{receipt.lines.map((line) =>
          `${line.variantSku ?? line.productSlug} × ${line.quantity} · BQ ${line.averageCostVnd.toLocaleString('vi-VN')} ₫`).join('; ')}</td>
      </tr>)}</tbody></table></div>}
    </section>
    <section className="admin-card inventory-card">
      <div className="inventory-section-head"><h2>Kiểm kê tồn khả dụng</h2>
        <p>Nhập số lượng còn có thể bán sau khi trừ hàng đã giữ cho đơn. Chủ shop duyệt chênh lệch; nếu tồn thay đổi trong lúc chờ, cần kiểm kê lại.</p></div>
      <form onSubmit={proposeCount} className="inventory-form inventory-count-form">
        <label className="field">Slug sản phẩm<input value={productSlug} onChange={(event) => setProductSlug(event.target.value)} required /></label>
        <label className="field">SKU biến thể (nếu có)<input value={variantSku} onChange={(event) => setVariantSku(event.target.value)} /></label>
        <label className="field">Tồn khả dụng đã đếm<input type="number" min="0" step="1" value={countedAvailable}
          onChange={(event) => setCountedAvailable(event.target.value)} required /></label>
        <label className="field">Lý do chênh lệch<input value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} required /></label>
        <div className="inventory-form-actions"><button className="btn btn-primary" type="submit" disabled={busy}>Gửi kiểm kê</button></div>
      </form>
      {counts.length === 0 ? <p className="inventory-empty">Chưa có biên bản kiểm kê.</p> : <div className="table-wrap inventory-table-wrap"><table className="data-table"><thead><tr><th>SKU</th><th>Dự kiến</th><th>Đã đếm</th><th>Trạng thái</th><th>Quyết định</th></tr></thead>
        <tbody>{counts.map((count) => <tr key={count._id ?? count.id}>
          <td>{count.variantSku ?? count.productSlug}</td><td>{count.expectedAvailable}</td><td>{count.countedAvailable}</td>
          <td>{count.status}</td><td>{count.status === 'PENDING' && ['admin', 'owner'].includes(role ?? '') && <>
            <button className="mini-btn" type="button" disabled={busy} onClick={() => void decideCount(count._id ?? count.id!, true)}>Duyệt</button>
            <button className="mini-btn" type="button" disabled={busy} onClick={() => void decideCount(count._id ?? count.id!, false)}>Từ chối</button>
          </>}</td>
        </tr>)}</tbody></table></div>}
    </section>
  </div>;
}
