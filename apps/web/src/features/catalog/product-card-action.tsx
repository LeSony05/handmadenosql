'use client';

import React, { useState } from 'react';
import type { ProductDetail, ProductSummary, ProductVariant } from '@handmade/shared-types';
import { getGuestSessionId, getMemberSession, memberFetch } from '../commerce/storefront-session';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

export function ProductCardAction({ product }: { product: ProductSummary }) {
  const [variants, setVariants] = useState<ProductVariant[] | null>(null);
  const [selectedSku, setSelectedSku] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  async function addItem(variantSku?: string) {
    const session = getMemberSession();
    const owner = session ? `user/${encodeURIComponent(session.user.id)}` : `guest/${getGuestSessionId()}`;
    const response = await memberFetch(`${API_BASE}/carts/${owner}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productSlug: product.slug, ...(variantSku ? { variantSku } : {}), quantity: 1 }),
    });
    if (!response.ok) throw new Error(response.status === 409 ? 'Sản phẩm vừa hết hàng. Vui lòng chọn sản phẩm khác.' : 'Chưa thêm được vào giỏ. Vui lòng thử lại.');
    setFeedback('Đã thêm vào giỏ.');
  }

  async function handleAdd() {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    try {
      if (variants !== null) {
        if (!selectedSku) {
          setFeedback('Vui lòng chọn màu hoặc kích cỡ.');
          return;
        }
        await addItem(selectedSku);
        return;
      }
      const response = await fetch(`${API_BASE}/products/${encodeURIComponent(product.slug)}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Chưa kiểm tra được phiên bản sản phẩm. Vui lòng thử lại.');
      const detail = await response.json() as ProductDetail;
      const available = detail.variants.filter((variant) => variant.stock > 0);
      if (detail.stock < 1 || detail.status !== 'active' || detail.variants.length > 0 && available.length === 0) {
        setFeedback('Sản phẩm hiện đã hết hàng.');
        return;
      }
      if (available.length > 1) {
        setVariants(available);
        setFeedback('Chọn màu hoặc kích cỡ rồi bấm thêm vào giỏ.');
        return;
      }
      await addItem(available[0]?.sku);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="product-card-action">
    {variants && <label className="product-card-variant">Màu / kích cỡ
      <select value={selectedSku} onChange={(event) => { setSelectedSku(event.target.value); setFeedback(''); }}>
        <option value="">Chọn phiên bản</option>
        {variants.map((variant) => <option key={variant.sku} value={variant.sku}>
          {variant.color} • {variant.weightOrSize}
        </option>)}
      </select>
    </label>}
    <button type="button" className="btn btn-primary product-card-add" onClick={() => void handleAdd()}
      disabled={busy || product.stock < 1 || product.status !== 'active'}
      aria-label={`Thêm ${product.name} vào giỏ hàng`}>
      {busy ? 'Đang thêm...' : product.stock < 1 ? 'Tạm hết hàng' : 'Thêm vào giỏ'}
    </button>
    {feedback && <p className="product-card-feedback" role="status">{feedback}{feedback === 'Đã thêm vào giỏ.' && <>
      {' '}<a href="/cart">Xem giỏ hàng</a>
    </>}</p>}
  </div>;
}
