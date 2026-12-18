'use client';

import React, { useState } from 'react';
import { formatVnd, type ProductDetail, type ProductSummary, type ProductVariant } from '@handmade/shared-types';
import { getMemberSession, memberFetch } from '../commerce/storefront-session';
import { LoginRequiredNotice } from '../commerce/login-required-notice';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function ProductCardAction({ product }: { product: ProductSummary }) {
  const [loadedVariants, setLoadedVariants] = useState<ProductVariant[] | null>(null);
  const variants = loadedVariants ?? product.variantOptions?.filter((variant) => variant.stock > 0) ?? null;
  const [selectedSku, setSelectedSku] = useState(() => product.variantOptions?.find((variant) => variant.stock > 0)?.sku ?? '');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [requiresLogin, setRequiresLogin] = useState(false);

  async function addItem(owner: string, variantSku?: string) {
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
    setFeedback('');
    const session = getMemberSession();
    if (session?.user.role !== 'customer') {
      setRequiresLogin(true);
      return;
    }
    setRequiresLogin(false);
    setBusy(true);
    try {
      const owner = `user/${encodeURIComponent(session.user.id)}`;
      if (variants !== null) {
        if (product.variantOptions?.length && variants.length === 0) {
          setFeedback('Sản phẩm hiện đã hết hàng.');
          return;
        }
        await addItem(owner, selectedSku || variants[0]?.sku);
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
      setLoadedVariants(available);
      setSelectedSku(available[0]?.sku ?? '');
      await addItem(owner, available[0]?.sku);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="product-card-action">
    {variants && variants.length > 1 && <label className="product-card-variant">Màu / kích cỡ
      <select value={selectedSku} onChange={(event) => { setSelectedSku(event.target.value); setFeedback(''); }}>
        {variants.map((variant) => <option key={variant.sku} value={variant.sku}>
          {variant.color} • {variant.weightOrSize} • {formatVnd(variant.priceVnd)}
        </option>)}
      </select>
    </label>}
    <button type="button" className="btn product-card-add" onClick={() => void handleAdd()}
      disabled={busy || product.stock < 1 || product.status !== 'active'}
      aria-label={`Thêm ${product.name} vào giỏ hàng`}>
      {busy ? 'Đang thêm...' : product.stock < 1 ? 'Tạm hết hàng' : 'Thêm vào giỏ'}
    </button>
    {feedback && <p className="product-card-feedback" role="status">{feedback}{feedback === 'Đã thêm vào giỏ.' && <>
      {' '}<a href="/cart">Xem giỏ hàng</a>
    </>}</p>}
    {requiresLogin && <LoginRequiredNotice returnTo={`/products/${encodeURIComponent(product.slug)}`} />}
  </div>;
}
