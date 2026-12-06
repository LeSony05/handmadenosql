'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd, type AuthSession } from '@handmade/shared-types';
import { getAdminSession, saveAdminSession } from '@/features/admin-session';
import { StaffLogin } from '@/features/staff-login';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface VoucherDto {
  id: string;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderVnd: number;
  maxDiscountVnd: number;
  active: boolean;
  usedCount: number;
}

interface FlashSaleItem {
  slug: string;
  name: string;
  originalPriceVnd: number;
  salePriceVnd: number;
  discountPercent: number;
  totalSlots: number;
  remainingSlots: number;
  ttlSeconds: number;
  redisKey: string;
}

export default function AdminMarketingPage() {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [vouchers, setVouchers] = useState<VoucherDto[]>([]);
  const [flashDeals, setFlashDeals] = useState<FlashSaleItem[]>([]);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('15');
  const [minOrderVnd, setMinOrderVnd] = useState('200000');
  const [feedback, setFeedback] = useState<string | null>(null);

  async function refreshAll() {
    const [vRes, fRes] = await Promise.all([
      fetch(`${API_BASE}/vouchers`, { cache: 'no-store' }).catch(() => null),
      fetch(`${API_BASE}/nosql-lab/flash-sale`, { cache: 'no-store' }).catch(() => null),
    ]);
    if (vRes?.ok) {
      const json = (await vRes.json()) as { items?: VoucherDto[] };
      setVouchers(json.items ?? []);
    }
    if (fRes?.ok) {
      const json = (await fRes.json()) as { items?: FlashSaleItem[] };
      setFlashDeals(json.items ?? []);
    }
  }

  useEffect(() => {
    setSession(getAdminSession());
    void refreshAll();
  }, []);

  if (!session || session.user.role !== 'admin') {
    return (
      <StaffLogin
        onLogin={(next) => {
          saveAdminSession(next);
          setSession(next);
        }}
      />
    );
  }

  async function handleCreateVoucher(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const res = await fetch(`${API_BASE}/vouchers`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session!.accessToken}`,
      },
      body: JSON.stringify({
        code,
        description,
        discountType,
        discountValue: Number(discountValue),
        minOrderVnd: Number(minOrderVnd),
      }),
    });
    const json = (await res.json()) as { code?: string; message?: string };
    if (!res.ok) {
      setFeedback(json.message ?? 'Không thể tạo mã giảm giá');
      return;
    }
    setCode('');
    setDescription('');
    setFeedback(`Đã tạo thành công mã giảm giá ${json.code}!`);
    await refreshAll();
  }

  async function handleToggleVoucher(id: string) {
    await fetch(`${API_BASE}/vouchers/${id}/toggle`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${session!.accessToken}` },
    });
    await refreshAll();
  }

  async function handleDeleteVoucher(id: string) {
    await fetch(`${API_BASE}/vouchers/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session!.accessToken}` },
    });
    setFeedback('Đã xóa mã giảm giá.');
    await refreshAll();
  }

  async function handleResetFlashSale(deal: FlashSaleItem) {
    const res = await fetch(`${API_BASE}/nosql-lab/flash-sale/reset`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session!.accessToken}`,
      },
      body: JSON.stringify({ slug: deal.slug, slots: deal.totalSlots, ttlHours: 6 }),
    });
    if (res.ok) {
      setFeedback(`Đã làm mới ${deal.totalSlots} suất (TTL 6 giờ) trên Redis cho "${deal.name}".`);
      await refreshAll();
    }
  }

  return (
    <div>
      <div className="admin-head">
        <div>
          <span className="eyebrow">MongoDB Vouchers + Redis Flash Sale</span>
          <h1>Quản lý Khuyến mãi &amp; Flash Sale</h1>
          <p>Tạo mã giảm giá áp dụng trực tiếp tại giỏ hàng và điều phối suất Flash Sale trên Redis.</p>
        </div>
        <button type="button" className="btn btn-outline" onClick={refreshAll}>
          Làm mới dữ liệu
        </button>
      </div>

      {feedback ? (
        <div
          role="status"
          style={{
            marginBottom: '18px',
            padding: '12px 16px',
            borderRadius: '12px',
            background: '#e6f4ee',
            color: '#1e6b52',
            fontWeight: 600,
          }}
        >
          {feedback}
        </div>
      ) : null}

      {/* Create Voucher Form */}
      <form className="admin-card" onSubmit={handleCreateVoucher}>
        <div className="admin-card-head">
          <h2>Tạo mã giảm giá mới (MongoDB: ma_giam_gia)</h2>
        </div>
        <div className="form-grid">
          <div className="field">
            <label>Mã giảm giá</label>
            <input
              required
              placeholder="VD: DALAT20"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          </div>
          <div className="field">
            <label>Loại giảm</label>
            <select
              value={discountType}
              onChange={(e) => setDiscountType(e.target.value as 'percent' | 'fixed')}
            >
              <option value="percent">Theo phần trăm (%)</option>
              <option value="fixed">Số tiền cố định (VNĐ)</option>
            </select>
          </div>
          <div className="field">
            <label>Giá trị giảm ({discountType === 'percent' ? '%' : 'VNĐ'})</label>
            <input
              type="number"
              required
              value={discountValue}
              onChange={(e) => setDiscountValue(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Đơn tối thiểu (VNĐ)</label>
            <input
              type="number"
              required
              value={minOrderVnd}
              onChange={(e) => setMinOrderVnd(e.target.value)}
            />
          </div>
          <div className="field" style={{ gridColumn: 'span 2' }}>
            <label>Mô tả hiển thị cho khách</label>
            <input
              placeholder="VD: Giảm 15% mừng mùa len mới Đà Lạt"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>
        <div style={{ marginTop: '16px' }}>
          <button type="submit" className="btn btn-primary">
            + Tạo mã giảm giá
          </button>
        </div>
      </form>

      {/* Vouchers Table */}
      <section className="admin-card">
        <div className="admin-card-head">
          <h2>Danh sách mã giảm giá ({vouchers.length})</h2>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mã</th>
                <th>Mô tả</th>
                <th>Mức giảm</th>
                <th>Đơn tối thiểu</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {vouchers.map((v) => (
                <tr key={v.id}>
                  <td><strong>{v.code}</strong></td>
                  <td className="muted">{v.description}</td>
                  <td className="money">
                    {v.discountType === 'percent' ? `${v.discountValue}%` : formatVnd(v.discountValue)}
                  </td>
                  <td className="money">{formatVnd(v.minOrderVnd)}</td>
                  <td>
                    <span className={`status ${v.active ? 'done' : 'pending'}`}>
                      {v.active ? 'Đang mở' : 'Tạm dừng'}
                    </span>
                  </td>
                  <td>
                    <div className="table-actions">
                      <button type="button" className="mini-btn" onClick={() => handleToggleVoucher(v.id)}>
                        {v.active ? 'Tạm dừng' : 'Kích hoạt'}
                      </button>
                      <button type="button" className="mini-btn" onClick={() => handleDeleteVoucher(v.id)}>
                        Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Redis Flash Sale Control */}
      <section className="admin-card">
        <div className="admin-card-head">
          <h2>Điều khiển Flash Sale trực tiếp trên Redis (Atomic Counter)</h2>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Sản phẩm</th>
                <th>Redis Key</th>
                <th>Giá sale</th>
                <th>Suất còn lại</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {flashDeals.map((deal) => (
                <tr key={deal.slug}>
                  <td><strong>{deal.name}</strong> (-{deal.discountPercent}%)</td>
                  <td><code>{deal.redisKey}</code></td>
                  <td className="money">{formatVnd(deal.salePriceVnd)}</td>
                  <td>
                    <span className={`status ${deal.remainingSlots > 0 ? 'done' : 'pending'}`}>
                      {deal.remainingSlots} / {deal.totalSlots} suất
                    </span>
                  </td>
                  <td>
                    <button type="button" className="mini-btn" onClick={() => handleResetFlashSale(deal)}>
                      Reset suất &amp; TTL 6h
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
