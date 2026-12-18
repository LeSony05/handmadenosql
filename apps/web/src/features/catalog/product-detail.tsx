'use client';

import React, { useEffect, useState } from 'react';
import {
  formatVnd,
  type ProductDetail as ProductDetailDto,
  type RecommendationResponse,
  type ReviewSummary,
} from '@handmade/shared-types';
import { ProductCard } from './product-card';
import { getGuestSessionId, getMemberSession, memberFetch } from '../commerce/storefront-session';
import { LoginRequiredNotice } from '../commerce/login-required-notice';

const bundledKitGuides = new Map([
  ['bo-kit-moc-tulip', 'tulip'],
  ['bo-kit-moc-gau-bo', 'gau-bo'],
  ['bo-kit-moc-tui-tote-hoa-cuc', 'tote-hoa-cuc'],
  ['bo-kit-moc-moc-khoa-meo-beo', 'meo-beo'],
]);

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export interface ProductDetailProps {
  product: ProductDetailDto | null;
  missingSlug?: string;
}

type DetailTabKey = 'description' | 'specifications' | 'reviews';

export function ProductDetail({ product, missingSlug }: ProductDetailProps) {
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState<DetailTabKey>('description');
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);
  const [requiresLogin, setRequiresLogin] = useState(false);
  const [addingToCart, setAddingToCart] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [liveReviews, setLiveReviews] = useState<ReviewSummary[]>([]);
  const [graphRecs, setGraphRecs] = useState<RecommendationResponse | null>(null);
  const [engravedName, setEngravedName] = useState('');
  const [embroideryColor, setEmbroideryColor] = useState('');
  const [dressColor, setDressColor] = useState('');
  const [customNote, setCustomNote] = useState('');

  useEffect(() => {
    if (!product || typeof window === 'undefined' || typeof fetch !== 'function') return;
    let active = true;

    void fetch(`${DEFAULT_API_BASE}/activity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actorId: getGuestSessionId(),
        actionType: 'VIEW_PRODUCT',
        productSlug: product.slug,
        metadata: { category: product.categorySlug },
      }),
    }).catch(() => undefined);

    void fetch(
      `${DEFAULT_API_BASE}/reviews?productSlug=${encodeURIComponent(product.slug)}`,
      { cache: 'no-store' },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: ReviewSummary[] } | null) => {
        if (active && data?.items) setLiveReviews(data.items);
      })
      .catch(() => undefined);

    void fetch(
      `${DEFAULT_API_BASE}/recommendations/${encodeURIComponent(product.slug)}?limit=4`,
      { cache: 'no-store' },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RecommendationResponse | null) => {
        if (active && data?.items?.length) setGraphRecs(data);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [product]);

  async function handleAddToCart() {
    if (!product || addingToCart) return;
    const session = getMemberSession();
    if (session?.user.role !== 'customer') {
      setCartFeedback(null);
      setRequiresLogin(true);
      return;
    }
    setRequiresLogin(false);
    const chosenVariant = product.variants[selectedVariantIndex];
    const availableStock = chosenVariant?.stock ?? product.stock;
    if (availableStock < 1 || quantity > Math.min(product.stock, availableStock, 99)) {
      setCartFeedback('Số lượng chọn vượt quá số hàng hiện có.');
      return;
    }
    setAddingToCart(true);
    setCartFeedback(null);
    const customOptions =
      engravedName.trim() || embroideryColor.trim() || dressColor.trim() || customNote.trim()
        ? {
            ...(engravedName.trim() ? { engravedName: engravedName.trim() } : {}),
            ...(embroideryColor.trim() ? { embroideryColor: embroideryColor.trim() } : {}),
            ...(dressColor.trim() ? { dressColor: dressColor.trim() } : {}),
            ...(customNote.trim() ? { note: customNote.trim() } : {}),
          }
        : undefined;

    try {
      const owner = `user/${encodeURIComponent(session.user.id)}`;
      const res = await memberFetch(`${DEFAULT_API_BASE}/carts/${owner}/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          productSlug: product.slug,
          variantSku: chosenVariant?.sku,
          quantity,
          ...(customOptions ? { customOptions } : {}),
        }),
      });
      if (!res.ok) {
        throw new Error('Không thể thêm sản phẩm vào giỏ hàng Redis');
      }
      void fetch(`${DEFAULT_API_BASE}/activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: session.user.id,
          actionType: 'ADD_TO_CART',
          productSlug: product.slug,
          metadata: { quantity: String(quantity) },
        }),
      }).catch(() => undefined);
      setCartFeedback(
        `Đã thêm ${quantity} × "${product.name}" vào giỏ hàng.`,
      );
    } catch (error) {
      setCartFeedback((error as Error).message);
    } finally {
      setAddingToCart(false);
    }
  }

  if (!product) {
    return (
      <section className="section">
        <div className="container">
          <div
            className="surface"
            style={{
              padding: '56px 32px',
              textAlign: 'center',
              borderRadius: 'var(--radius-lg)',
            }}
          >
            <span className="eyebrow">HTTP 404 • Không tìm thấy</span>
            <h1 style={{ fontSize: 'clamp(2rem, 4vw, 3.2rem)', marginBottom: '14px' }}>
              Không tìm thấy sản phẩm
            </h1>
            <p className="muted" style={{ maxWidth: '520px', marginInline: 'auto', marginBottom: '26px' }}>
              Sản phẩm bạn đang tìm{missingSlug ? ` (“${missingSlug}”)` : ''} không tồn tại hoặc đã
              được ngừng kinh doanh.
            </p>
            <a className="btn btn-primary" href="/products">
              Quay lại danh sách sản phẩm
            </a>
          </div>
        </div>
      </section>
    );
  }

  const guide = bundledKitGuides.get(product.slug);
  const kitLink = (url: string | undefined, extension: string) =>
    url && /^https?:\/\//i.test(url) ? url : guide ? `/kits/${guide}.${extension}` : undefined;
  const chartUrl = kitLink(product.kitResources?.chartPdfUrl, 'pdf');
  const videoUrl = kitLink(product.kitResources?.videoUrl, 'mp4');
  const activeVariant = product.variants[selectedVariantIndex];
  const displayPriceVnd = activeVariant ? activeVariant.priceVnd : product.priceVnd;
  const displayStock = Math.min(product.stock, activeVariant?.stock ?? product.stock);
  const maxQuantity = Math.min(displayStock, 99);
  const formattedPrice = formatVnd(displayPriceVnd);
  const productImages = Array.from(new Set([...(product.imageUrls ?? []), product.imageUrl].filter((url): url is string => Boolean(url))));
  const selectedImage = productImages[selectedImageIndex] ?? productImages[0];

  return (
    <>
      <section>
        <div className="container detail-layout">
          <div className="detail-gallery">
            <div className="detail-main-art" style={selectedImage ? { padding: 0, overflow: 'hidden' } : undefined}>
              {selectedImage ? (
                <img
                  src={selectedImage}
                  alt={`${product.name} — ảnh ${selectedImageIndex + 1} trên ${productImages.length}`}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                    borderRadius: 'inherit',
                  }}
                />
              ) : (
                <svg viewBox="0 0 420 470" aria-label={product.name}>
                  <ellipse cx="210" cy="258" rx="143" ry="118" fill="#ec6847" />
                  <g fill="none" stroke="#b83f2a" strokeWidth="10" opacity=".66">
                    <path d="M80 232c88-8 191 21 252 75" />
                    <path d="M103 170c44 98 103 164 181 190" />
                    <path d="M194 143c-18 97 20 187 87 234" />
                    <path d="M303 172c-97 16-171 64-207 138" />
                  </g>
                </svg>
              )}
              {selectedImage?.startsWith('/images/products/') && <span className="detail-photo-note">Ảnh minh họa</span>}
            </div>
            {productImages.length > 1 && <div className="detail-image-thumbs" aria-label="Ảnh sản phẩm">
              {productImages.map((url, index) => <button
                key={url}
                type="button"
                className={index === selectedImageIndex ? 'detail-image-thumb active' : 'detail-image-thumb'}
                aria-label={`Xem ảnh sản phẩm ${index + 1}`}
                aria-pressed={index === selectedImageIndex}
                onClick={() => setSelectedImageIndex(index)}
              >
                <img src={url} alt="" loading="lazy" />
              </button>)}
            </div>}
          </div>

          <div className="detail-copy">
            <div className="breadcrumbs">
              <a href="/">Trang chủ</a>
              <span>/</span>
              <a href={`/products?category=${product.categorySlug}`}>{product.categoryName}</a>
              <span>/</span>
              <span>{product.name}</span>
            </div>
            <span className="eyebrow">{product.tag ?? 'Bộ sưu tập thủ công'}</span>
            <h1>{product.name}</h1>
            <div className="detail-rating">
              <span className="stars">★★★★★</span>
              <span>
                {product.ratingAverage.toFixed(1)} • {product.ratingCount} đánh giá
              </span>
            </div>
            <div className="detail-price money">{formattedPrice}</div>
            <p className="detail-desc">{product.shortDescription}</p>

            {product.variants.length > 0 ? (
              <div className="option-group">
                <div className="option-label">
                  <span>
                    Phân loại: {activeVariant?.color} ({activeVariant?.weightOrSize})
                    {activeVariant?.dyeLot ? (
                      <strong style={{ marginLeft: '8px', color: '#1e654f' }}>
                        • Lô nhuộm: {activeVariant.dyeLot}
                      </strong>
                    ) : null}
                  </span>
                  <span className="muted">Còn {displayStock} sản phẩm</span>
                </div>
                <div className="chips">
                  {product.variants.map((variant, index) => (
                    <button
                      key={variant.sku}
                      type="button"
                      className={`chip ${index === selectedVariantIndex ? 'active' : ''}`}
                      aria-pressed={index === selectedVariantIndex}
                      disabled={variant.stock < 1}
                      onClick={() => { setSelectedVariantIndex(index); setQuantity(1); setCartFeedback(null); setRequiresLogin(false); }}
                    >
                      {variant.color} • {variant.weightOrSize}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="option-group">
                <div className="option-label">
                  <span>Tình trạng</span>
                  <span className="muted">Còn {displayStock} sản phẩm</span>
                </div>
              </div>
            )}

            {product.productType === 'handmade' || product.categorySlug === 'handmade' ? (
              <div
                className="surface"
                style={{
                  padding: '16px',
                  borderRadius: '14px',
                  marginBottom: '16px',
                  border: '1px solid var(--line)',
                }}
              >
                <div style={{ fontWeight: 700, marginBottom: '8px', fontSize: '.92rem' }}>
                  Cá nhân hóa sản phẩm Handmade (Custom Options)
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                  <label style={{ fontSize: '.82rem', display: 'grid', gap: '4px' }}>
                    <span>Tên thêu ({engravedName.length}/25 ký tự)</span>
                    <input
                      aria-label="Tên thêu tùy chọn"
                      maxLength={25}
                      placeholder="VD: Bé Bắp 2026"
                      value={engravedName}
                      onChange={(e) => setEngravedName(e.target.value)}
                      style={{ minHeight: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--line)' }}
                    />
                  </label>
                  <label style={{ fontSize: '.82rem', display: 'grid', gap: '4px' }}>
                    <span>Màu chỉ thêu</span>
                    <input
                      aria-label="Màu chỉ thêu"
                      placeholder="VD: Vàng ánh kim"
                      value={embroideryColor}
                      onChange={(e) => setEmbroideryColor(e.target.value)}
                      style={{ minHeight: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--line)' }}
                    />
                  </label>
                  <label style={{ fontSize: '.82rem', display: 'grid', gap: '4px' }}>
                    <span>Màu áo / nơ</span>
                    <input
                      aria-label="Màu áo hoặc nơ"
                      placeholder="VD: Hồng Pastel"
                      value={dressColor}
                      onChange={(e) => setDressColor(e.target.value)}
                      style={{ minHeight: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--line)' }}
                    />
                  </label>
                  <label style={{ fontSize: '.82rem', display: 'grid', gap: '4px' }}>
                    <span>Ghi chú thiệp / hộp quà</span>
                    <input
                      aria-label="Ghi chú cá nhân hóa"
                      placeholder="VD: Kèm thiệp sinh nhật"
                      value={customNote}
                      onChange={(e) => setCustomNote(e.target.value)}
                      style={{ minHeight: '38px', padding: '0 10px', borderRadius: '8px', border: '1px solid var(--line)' }}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            <div className="purchase-row">
              <div className="quantity">
                <button
                  type="button"
                  aria-label="Giảm số lượng"
                  disabled={quantity <= 1}
                  onClick={() => setQuantity((prev) => Math.max(1, prev - 1))}
                >
                  −
                </button>
                <strong>{quantity}</strong>
                <button
                  type="button"
                  aria-label="Tăng số lượng"
                  disabled={quantity >= maxQuantity}
                  onClick={() => setQuantity((prev) => Math.min(maxQuantity, prev + 1))}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={addingToCart || displayStock < 1}
                onClick={() => void handleAddToCart()}
              >
                {addingToCart
                  ? 'Đang thêm...'
                  : displayStock < 1 ? 'Tạm hết hàng' : `Thêm vào giỏ • ${formatVnd(displayPriceVnd * quantity)}`}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                aria-label="Lưu vào danh sách yêu thích"
                onClick={async () => {
                  if (!getMemberSession()) { setCartFeedback('Vui lòng đăng nhập để lưu sản phẩm yêu thích.'); return; }
                  const res = await memberFetch(`${DEFAULT_API_BASE}/nosql-lab/wishlist/toggle`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      productSlug: product.slug,
                    }),
                  }).catch(() => null);
                  if (res?.ok) {
                    const data = (await res.json()) as { wishlisted: boolean };
                    setWishlisted(data.wishlisted);
                    setCartFeedback(
                      data.wishlisted
                        ? 'Đã lưu sản phẩm vào danh sách Yêu thích.'
                        : 'Đã bỏ sản phẩm khỏi danh sách Yêu thích.',
                    );
                  }
                }}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill={wishlisted ? 'var(--coral)' : 'none'}
                  stroke={wishlisted ? 'var(--coral)' : 'currentColor'}
                  strokeWidth="2"
                >
                  <path d="M12 21s-7-4.5-9.2-8.8C1 8.6 3.2 5 6.8 5c2 0 3.7 1.1 5.2 2.8C13.5 6.1 15.2 5 17.2 5 20.8 5 23 8.6 21.2 12.2 19 16.5 12 21 12 21Z" />
                </svg>
                {wishlisted ? 'Đã yêu thích' : 'Yêu thích'}
              </button>
            </div>
            {maxQuantity > 0 && <p className="detail-quantity-limit" aria-live="polite">
              Tối đa {maxQuantity} sản phẩm cho phân loại này.
            </p>}
            {requiresLogin && <LoginRequiredNotice returnTo={`/products/${encodeURIComponent(product.slug)}`} />}
            {cartFeedback ? (
              <div
                role="status"
                style={{
                  marginTop: '12px',
                  padding: '10px 14px',
                  borderRadius: '12px',
                  background: '#d9f4e9',
                  color: '#1e654f',
                  fontSize: '.88rem',
                  fontWeight: 600,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                }}
              >
                <span>{cartFeedback}</span>
                {cartFeedback.startsWith('Đã thêm ') && <a href="/cart" style={{ textDecoration: 'underline', whiteSpace: 'nowrap' }}>
                  Xem giỏ hàng →
                </a>}
              </div>
            ) : null}

            {product.benefits.length > 0 ? (
              <div className="detail-benefits">
                {product.benefits.map((benefit) => (
                  <div key={benefit} className="detail-benefit">
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                    {benefit}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <section className="detail-extended">
        <div className="container">
          <div className="detail-tabs" role="tablist" aria-label="Thông tin chi tiết sản phẩm">
            <button
              type="button"
              className={`detail-tab ${activeTab === 'description' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'description'}
              onClick={() => setActiveTab('description')}
            >
              Mô tả chi tiết
            </button>
            <button
              type="button"
              className={`detail-tab ${activeTab === 'specifications' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'specifications'}
              onClick={() => setActiveTab('specifications')}
            >
              Thông số kỹ thuật
            </button>
            <button
              type="button"
              className={`detail-tab ${activeTab === 'reviews' ? 'active' : ''}`}
              role="tab"
              aria-selected={activeTab === 'reviews'}
              onClick={() => setActiveTab('reviews')}
            >
              Đánh giá ({product.ratingCount})
            </button>
          </div>

          {activeTab === 'description' ? (
            <div className="detail-panel active" role="tabpanel">
              <div className="detail-info-grid">
                <div className="detail-prose">
                  <span className="eyebrow">Hiểu hơn về sản phẩm</span>
                  <h2>{product.descriptionTitle || product.name}</h2>
                  {product.descriptionParagraphs.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                  {product.recommendedUses.length > 0 ? (
                    <>
                      <h3>Phù hợp để làm gì?</h3>
                      <ul className="use-list">
                        {product.recommendedUses.map((useItem) => (
                          <li key={useItem}>{useItem}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </div>
                {product.careInstructions.length > 0 ? (
                  <aside className="care-card">
                    <span className="eyebrow">Dùng bền hơn</span>
                    <h3>Hướng dẫn bảo quản</h3>
                    <ul className="care-list">
                      {product.careInstructions.map((care) => (
                        <li key={care.step}>
                          <span className="care-number">{care.step}</span>
                          <span>
                            <strong>{care.title}</strong>
                            <br />
                            <small>{care.detail}</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </aside>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeTab === 'specifications' ? (
            <div className="detail-panel active" role="tabpanel">
              <div className="spec-layout">
                <div>
                  <div className="section-head" style={{ marginBottom: '22px' }}>
                    <div>
                      <span className="eyebrow">Thông tin sản phẩm</span>
                      <h2>Thông số kỹ thuật</h2>
                    </div>
                  </div>
                  <table className="spec-table">
                    <tbody>
                      {product.specifications.map((spec) => (
                        <tr key={spec.label}>
                          <th>{spec.label}</th>
                          <td>{spec.value}</td>
                        </tr>
                      ))}
                      {Object.entries(product.attributes ?? {}).map(([key, value]) => {
                        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return null;
                        const labels: Record<string, string> = {
                          fiber_composition: 'Thành phần sợi',
                          yarn_weight: 'Trọng lượng cuộn',
                          recommended_crochet_hook: 'Kim móc khuyến nghị',
                          hook_size_mm: 'Cỡ đầu kim',
                          material: 'Chất liệu',
                          ergonomic_grip: 'Tay cầm công thái học',
                          dimensions_cm: 'Kích thước (cm)',
                          filling_material: 'Chất liệu ruột gòn',
                          crafting_lead_time_days: 'Thời gian chế tác (ngày)',
                          allow_customization: 'Hỗ trợ cá nhân hóa',
                          difficulty_level: 'Độ khó',
                          includes_chart_pdf: 'Kèm chart móc PDF',
                        };
                        const label = labels[key] ?? key.replaceAll('_', ' ');
                        return (
                          <tr key={key}>
                            <th>{label}</th>
                            <td>{typeof value === 'boolean' ? (value ? 'Có' : 'Không') : value}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {(chartUrl || videoUrl) && <div className="detail-actions">
                    {chartUrl &&
                      <a className="btn btn-outline" href={chartUrl} target="_blank" rel="noreferrer">
                        Mở chart móc PDF
                      </a>}
                    {videoUrl &&
                      <a className="btn btn-outline" href={videoUrl} target="_blank" rel="noreferrer">
                        Xem video hướng dẫn
                      </a>}
                  </div>}
                </div>
                <aside className="stock-card">
                  <span className="eyebrow">Tình trạng kho</span>
                  <h3>Còn {displayStock} sản phẩm sẵn sàng</h3>
                  <p>Mức tồn kho ổn định. Đơn đặt trước 15:00 được chuẩn bị trong ngày.</p>
                </aside>
              </div>
            </div>
          ) : null}

          {activeTab === 'reviews' ? (
            <div className="detail-panel active" role="tabpanel">
              <div className="section-head">
                <div>
                  <span className="eyebrow">Đánh giá đã xác minh</span>
                  <h2>Khách hàng nói gì?</h2>
                </div>
              </div>
              <div className="review-layout">
                <aside className="review-summary">
                  <span className="muted">Điểm trung bình</span>
                  <div className="review-score">{product.ratingAverage.toFixed(1)}</div>
                  <div className="stars">★★★★★</div>
                  <p className="muted">Dựa trên {product.ratingCount} đánh giá</p>
                </aside>
                <div className="review-list">
                  {liveReviews.length > 0 ? (
                    liveReviews.map((review) => (
                      <article key={review.id} className="review-card">
                        <div className="review-head">
                          <div className="review-author">
                            <span className="review-avatar">
                              {review.authorName.slice(0, 2).toUpperCase()}
                            </span>
                            <span>
                              <strong>{review.authorName}</strong>
                              <br />
                              <small className="verified">
                                {review.verifiedPurchase ? '✓ Đã mua hàng' : 'Khách hàng'}
                              </small>
                            </span>
                          </div>
                          <span className="review-stars">{'★'.repeat(review.rating)}</span>
                        </div>
                        {review.title && <h3>{review.title}</h3>}
                        <p>{review.comment}</p>
                        {review.photos?.map((photo, index) => /^(?:https?:\/\/|data:image\/(?:jpeg|png|webp);base64,)/i.test(photo) && (
                          <img key={index} src={photo} alt={`Ảnh đánh giá ${index + 1}`} width={96} height={96} loading="lazy" />
                        ))}
                        {review.reply ? (
                          <p className="muted" style={{ marginTop: '8px', fontSize: '.85rem' }}>
                            <strong>Phản hồi Mây &amp; Len:</strong> {review.reply}
                          </p>
                        ) : null}
                      </article>
                    ))
                  ) : (
                    product.recentReviews?.length ? product.recentReviews.map((review) => (
                      <article key={review.reviewId} className="review-card">
                        <strong>{review.authorName}</strong>
                        <span className="review-stars">{'★'.repeat(review.rating)}</span>
                        <p>{review.comment}</p>
                      </article>
                    )) : <p>Chưa có đánh giá cho sản phẩm này.</p>
                  )}
                </div>
              </div>
            </div>
          ) : null}

          {graphRecs && graphRecs.items.length > 0 ? (
            <section className="related-block">
              <div className="section-head">
                <div>
                  <span className="eyebrow">
                    Neo4j Graph Engine ({graphRecs.sourceEngine})
                  </span>
                  <h2>Gợi ý cá nhân hóa từ đồ thị quan hệ</h2>
                </div>
              </div>
              <div className="product-grid">
                {graphRecs.items.map((item) => (
                  <a
                    key={item.productSlug}
                    href={`/products/${item.productSlug}`}
                    className="surface"
                    style={{
                      padding: '18px',
                      borderRadius: '18px',
                      display: 'grid',
                      gap: '6px',
                    }}
                  >
                    <span className="eyebrow">{item.categoryName}</span>
                    <strong>{item.productName}</strong>
                    <span className="muted" style={{ fontSize: '.82rem' }}>
                      {item.reason} (score: {item.score})
                    </span>
                    <span className="money" style={{ fontWeight: 800 }}>
                      {formatVnd(item.priceVnd)}
                    </span>
                  </a>
                ))}
              </div>
            </section>
          ) : null}

          {product.relatedProducts.length > 0 ? (
            <section className="related-block">
              <div className="section-head">
                <div>
                  <span className="eyebrow">Có thể bạn sẽ thích</span>
                  <h2>Sản phẩm bạn có thể thích</h2>
                </div>
                <a className="btn btn-outline" href="/products">
                  Xem tất cả
                </a>
              </div>
              <div className="product-grid">
                {product.relatedProducts.slice(0, 4).map((related) => (
                  <ProductCard key={related.id} product={related} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </section>
    </>
  );
}
