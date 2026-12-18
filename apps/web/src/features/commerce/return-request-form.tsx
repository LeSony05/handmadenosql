'use client';

import React, { useState } from 'react';
import type { OrderDetail } from '@handmade/shared-types';
import { memberFetch } from './storefront-session';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function ReturnRequestForm({ order, onSubmitted }: { order: OrderDetail; onSubmitted: () => Promise<void> }) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [kind, setKind] = useState<'RETURN_EXCHANGE' | 'REFUND_ONLY'>('RETURN_EXCHANGE');
  const [reason, setReason] = useState<'SHOP_ERROR' | 'DAMAGED_IN_TRANSIT' | 'WRONG_ITEM' | 'OTHER'>('SHOP_ERROR');
  const [detail, setDetail] = useState('');
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const items = order.items.map((line, orderLineIndex) => ({ productSlug: line.productSlug, variantSku: line.variantSku,
      orderLineIndex, quantity: quantities[String(orderLineIndex)] ?? 0 })).filter((line) => line.quantity > 0);
    if (!items.length || detail.trim().length < 10) {
      setMessage('Chọn sản phẩm và mô tả lỗi ít nhất 10 ký tự.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const photoUrls: string[] = [];
      for (const file of photos) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
          throw new Error('Mỗi ảnh phải là JPEG, PNG hoặc WebP, tối đa 5 MB.');
        }
        const form = new FormData();
        form.append('purpose', 'return');
        form.append('file', file);
        const uploaded = await memberFetch(`${API_BASE}/uploads/images`, { method: 'POST', body: form });
        const result = await uploaded.json() as { url?: string; message?: string };
        if (!uploaded.ok || !result.url) throw new Error(result.message ?? 'Không thể tải ảnh chứng cứ.');
        photoUrls.push(result.url);
      }
      const response = await memberFetch(`${API_BASE}/returns`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderCode: order.orderCode, kind, reason, detail: detail.trim(), items, photoUrls }) });
      const result = await response.json() as { message?: string };
      if (!response.ok) throw new Error(result.message ?? 'Không thể gửi yêu cầu.');
      setMessage('Đã gửi yêu cầu. Shop sẽ kiểm tra và phản hồi.');
      await onSubmitted();
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }

  return <form onSubmit={submit} aria-label="Yêu cầu sau bán" style={{ display: 'grid', gap: 12, padding: 16, borderTop: '1px solid var(--border)' }}>
    <strong>Yêu cầu sau bán cho {order.orderCode}</strong>
    {order.items.map((line, orderLineIndex) => <label key={orderLineIndex} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <span>{line.productName} · {line.variantLabel} ({line.variantSku}) · đã mua {line.quantity}</span>
      <input aria-label={`Số lượng trả ${line.variantSku}`} type="number" min="0" max={line.quantity} step="1"
        value={quantities[String(orderLineIndex)] ?? 0} onChange={(event) => setQuantities((current) => ({ ...current,
          [String(orderLineIndex)]: Math.max(0, Math.min(line.quantity, Math.trunc(Number(event.target.value) || 0))) }))}
        style={{ width: 72 }} />
    </label>)}
    <label>Loại yêu cầu <select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
      <option value="RETURN_EXCHANGE">Đổi/trả hàng</option><option value="REFUND_ONLY">Chỉ yêu cầu hoàn tiền</option>
    </select></label>
    <label>Lý do <select value={reason} onChange={(event) => setReason(event.target.value as typeof reason)}>
      <option value="SHOP_ERROR">Lỗi từ shop</option><option value="DAMAGED_IN_TRANSIT">Hư hỏng khi vận chuyển</option>
      <option value="WRONG_ITEM">Giao sai hàng</option><option value="OTHER">Lý do khác</option>
    </select></label>
    <label>Mô tả chi tiết <textarea required minLength={10} maxLength={1000} value={detail}
      onChange={(event) => setDetail(event.target.value)} /></label>
    <label>Ảnh chứng cứ (tối đa 5 ảnh) <input type="file" accept="image/jpeg,image/png,image/webp" multiple
      onChange={(event) => setPhotos(Array.from(event.target.files ?? []).slice(0, 5))} /></label>
    <button className="btn btn-primary btn-sm" type="submit" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi yêu cầu'}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
