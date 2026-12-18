'use client';

import { useEffect, useState } from 'react';
import { formatVnd, type AuthSession, type CartItemSnapshot, type CartSnapshot } from '@handmade/shared-types';
import { renderProductArtwork } from '../catalog/product-card';
import { cartLineKey, getCheckoutSelection, saveCheckoutSelection } from './cart-selection';
import { ensureGuestCartSession, getGuestSessionId, getMemberSession, memberFetch } from './storefront-session';

const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export function CartPage() {
  const [cart, setCart] = useState<CartSnapshot | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [guestId, setGuestId] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [productImages, setProductImages] = useState<Record<string, string>>({});
  const [changing, setChanging] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    setSelected(getCheckoutSelection());
    const member = getMemberSession();
    setSession(member);
    void (async () => {
      try {
        const id = await ensureGuestCartSession().catch(() => getGuestSessionId());
        if (!active) return;
        setGuestId(id);
        const owner = member ? `user/${encodeURIComponent(member.user.id)}` : `guest/${id}`;
        const response = await memberFetch(`${apiBase}/carts/${owner}`, {
          cache: 'no-store', ...(!member ? { credentials: 'include' as const } : {}),
        });
        if (!response.ok) throw new Error('Không thể tải giỏ hàng. Vui lòng thử lại.');
        const liveCart = await response.json() as CartSnapshot;
        if (active) { setCart(liveCart); setLoading(false); }
        const images = await Promise.all([...new Set(liveCart.items.map((item) => item.productSlug))].map(async (slug) => {
          try {
            const productResponse = await fetch(`${apiBase}/products/${encodeURIComponent(slug)}`);
            if (!productResponse.ok) return [slug, ''] as const;
            const product = await productResponse.json() as { imageUrl?: string; imageUrls?: string[] };
            return [slug, product.imageUrl ?? product.imageUrls?.[0] ?? ''] as const;
          } catch { return [slug, ''] as const; }
        }));
        if (active) setProductImages(Object.fromEntries(images));
      } catch (error) {
        if (active) setMessage((error as Error).message);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const items = cart?.items ?? [];
  const chosenItems = items.filter((item) => selected.includes(cartLineKey(item)));
  const chosenQuantity = chosenItems.reduce((total, item) => total + item.quantity, 0);
  const chosenSubtotal = chosenItems.reduce((total, item) => total + item.lineTotalVnd, 0);
  const allSelected = items.length > 0 && chosenItems.length === items.length;

  function updateSelection(keys: string[]) {
    setSelected(keys);
    saveCheckoutSelection(keys);
  }

  async function changeQuantity(item: CartItemSnapshot, quantity: number) {
    if (changing || !cart || !guestId) return;
    setChanging(true);
    setMessage('');
    try {
      const owner = session ? `user/${encodeURIComponent(session.user.id)}` : `guest/${guestId}`;
      const response = await memberFetch(`${apiBase}/carts/${owner}/items`, {
        method: 'PATCH', ...(!session ? { credentials: 'include' as const } : {}),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productSlug: item.productSlug, variantSku: item.variantSku,
          customOptions: item.customOptions, quantity }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({})) as { message?: string };
        throw new Error(error.message ?? 'Không thể cập nhật giỏ hàng.');
      }
      setCart(await response.json() as CartSnapshot);
      if (quantity === 0) updateSelection(selected.filter((key) => key !== cartLineKey(item)));
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setChanging(false);
    }
  }

  function buySelected() {
    if (!chosenItems.length) return;
    saveCheckoutSelection(chosenItems.map(cartLineKey));
    window.location.assign('/checkout');
  }

  return <div className="container section cart-page">
    <div className="section-head"><div><span className="eyebrow">Mây &amp; Len</span><h1>Giỏ hàng</h1>
      <p className="muted">Chọn sản phẩm muốn mua, sau đó tiếp tục đến thanh toán.</p></div></div>
    {message && <p className="cart-message" role="status">{message}</p>}
    {loading ? <div className="surface cart-empty">Đang tải giỏ hàng…</div> : items.length === 0 ?
      <div className="surface cart-empty"><h2>Giỏ hàng đang trống</h2><p className="muted">Cùng tìm món đồ len bạn yêu thích nhé.</p>
        <a className="btn btn-primary" href="/products">Khám phá sản phẩm</a></div> : <>
        <div className="cart-table-head" aria-hidden="true"><span>Sản phẩm</span><span>Đơn giá</span>
          <span>Số lượng</span><span>Số tiền</span><span>Thao tác</span></div>
        <section className="surface cart-lines" aria-label="Sản phẩm trong giỏ hàng">
          {items.map((item) => {
            const key = cartLineKey(item);
            const checked = selected.includes(key);
            return <article className="cart-line" key={key}>
              <label className="cart-line-select"><input type="checkbox" checked={checked}
                aria-label={`Chọn ${item.productName}, ${item.variantLabel}`}
                onChange={() => updateSelection(checked ? selected.filter((value) => value !== key) : [...selected, key])} /></label>
              <a className={`cart-line-image visual-${item.visualTheme ?? 'coral'}`} href={`/products/${item.productSlug}`}
                aria-label={`Xem ${item.productName}`}>
                {productImages[item.productSlug] ? <img src={productImages[item.productSlug]} alt="" loading="lazy" />
                  : renderProductArtwork(item.visualTheme)}
              </a>
              <div className="cart-line-info"><a href={`/products/${item.productSlug}`}>{item.productName}</a>
                <span>{item.variantLabel}{item.dyeLot ? ` · Lô ${item.dyeLot}` : ''}</span>
                {item.customOptions && <small>Cá nhân hóa: {Object.values(item.customOptions).filter(Boolean).join(' · ')}</small>}</div>
              <span className="cart-line-unit money">{formatVnd(item.unitPriceVnd)}</span>
              <div className="cart-qty"><button type="button" disabled={changing} aria-label={`Giảm ${item.productName}`}
                onClick={() => void changeQuantity(item, Math.max(0, item.quantity - 1))}>−</button>
                <span>{item.quantity}</span><button type="button" disabled={changing || item.quantity >= 99}
                  aria-label={`Tăng ${item.productName}`} onClick={() => void changeQuantity(item, item.quantity + 1)}>+</button></div>
              <strong className="cart-line-total money">{formatVnd(item.lineTotalVnd)}</strong>
              <button className="cart-remove" type="button" disabled={changing}
                onClick={() => void changeQuantity(item, 0)}>Xóa</button>
            </article>;
          })}
        </section>
        <div className="surface cart-purchase-bar">
          <label className="cart-select-all"><input type="checkbox" checked={allSelected}
            onChange={() => updateSelection(allSelected ? [] : items.map(cartLineKey))} />
            Chọn tất cả ({items.length})</label>
          <div className="cart-purchase-total"><span>Tổng thanh toán ({chosenQuantity} sản phẩm)</span>
            <strong className="money">{formatVnd(chosenSubtotal)}</strong>
            <small>Phí giao hàng và ưu đãi được tính ở bước thanh toán.</small></div>
          <button type="button" className="btn btn-primary cart-buy" disabled={!chosenItems.length} onClick={buySelected}>Mua hàng</button>
        </div>
      </>}
  </div>;
}
