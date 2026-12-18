'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd, VoucherQuoteInputSchema, type VoucherDto } from '@handmade/shared-types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function VoucherBar() {
  const [vouchers, setVouchers] = useState<VoucherDto[]>([]);
  const [code, setCode] = useState('');
  const [subtotalInput, setSubtotalInput] = useState('450000');
  const [result, setResult] = useState<{
    valid: boolean;
    message: string;
    discountVnd: number;
    finalTotalVnd: number;
  } | null>(null);

  useEffect(() => {
    fetch(`${API_BASE}/vouchers?activeOnly=true`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((json: { items?: VoucherDto[] }) => setVouchers(json.items ?? []))
      .catch(() => undefined);
  }, []);

  async function applyVoucher(targetCode: string) {
    setCode(targetCode);
    const parsed = VoucherQuoteInputSchema.safeParse({ code: targetCode, subtotalVnd: Number(subtotalInput) });
    if (!parsed.success) {
      setResult({ valid: false, message: parsed.error.issues[0]?.message ?? 'Thông tin mã không hợp lệ',
        discountVnd: 0, finalTotalVnd: 0 });
      return;
    }
    const res = await fetch(`${API_BASE}/vouchers/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
    }).catch(() => null);
    if (res?.ok) {
      setResult((await res.json()) as typeof result);
    }
  }

  return (
    <div className="container" style={{ paddingTop: '28px' }}>
      <section className="surface" style={{ padding: '20px 24px', display: 'grid', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <span className="eyebrow" style={{ marginBottom: '4px' }}>Ưu đãi Mây &amp; Len</span>
            <h3 style={{ margin: 0 }}>Kiểm tra &amp; áp dụng mã giảm giá (Voucher)</h3>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {vouchers.map((v) => (
              <button
                key={v.id}
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void applyVoucher(v.code)}
                title={v.description}
              >
                {v.code}
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void applyVoucher(code);
          }}
          style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}
        >
          <input
            type="text"
            placeholder="Nhập mã (VD: MAYLEN10)"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            style={{
              height: '42px',
              padding: '0 14px',
              borderRadius: '10px',
              border: '1px solid var(--line)',
              minWidth: '200px',
            }}
          />
          <input
            type="number"
            aria-label="Giá trị tạm tính đơn hàng"
            value={subtotalInput}
            onChange={(e) => setSubtotalInput(e.target.value)}
            style={{
              height: '42px',
              padding: '0 14px',
              borderRadius: '10px',
              border: '1px solid var(--line)',
              width: '160px',
            }}
          />
          <button type="submit" className="btn btn-primary btn-sm">
            Áp dụng mã
          </button>
        </form>

        {result ? (
          <div
            role="status"
            style={{
              padding: '10px 14px',
              borderRadius: '10px',
              background: result.valid ? '#e6f4ee' : '#fef2f2',
              color: result.valid ? '#1e6b52' : '#991b1b',
              fontSize: '.88rem',
              fontWeight: 600,
            }}
          >
            {result.message}
            {result.valid ? (
              <span>
                {' '}— Thanh toán còn: <strong className="money">{formatVnd(result.finalTotalVnd)}</strong>
              </span>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
