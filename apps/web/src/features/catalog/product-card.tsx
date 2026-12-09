import React from 'react';
import { formatVnd, type ProductSummary, type VisualTheme } from '@handmade/shared-types';
import { ProductCardAction } from './product-card-action';

const VISUAL_CLASS_MAP: Record<VisualTheme, string> = {
  coral: 'visual-coral',
  mint: 'visual-mint',
  yellow: 'visual-yellow',
  purple: 'visual-purple',
  cream: 'visual-cream',
  blue: 'visual-blue',
};

export function renderProductArtwork(visualTheme: VisualTheme) {
  if (visualTheme === 'mint') {
    return (
      <svg className="product-svg" viewBox="0 0 220 230" aria-hidden="true">
        <rect x="39" y="69" width="142" height="116" rx="22" fill="#fff9ef" />
        <path d="M72 69c5-39 72-39 78 0" fill="none" stroke="#6d4a34" strokeWidth="7" />
        <circle cx="90" cy="126" r="35" fill="#f3b8ba" />
        <path d="m136 97 26 59m-8-64 18 62" stroke="#9a6a41" strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  if (visualTheme === 'yellow') {
    return (
      <svg className="product-svg" viewBox="0 0 220 230" aria-hidden="true">
        <path d="M53 98h114l-9 101H62Z" fill="#fff9ef" stroke="#6d4a34" strokeWidth="5" />
        <path d="M78 99c0-67 64-67 64 0" fill="none" stroke="#6d4a34" strokeWidth="9" />
        <g fill="#ec6847">
          <circle cx="88" cy="137" r="9" />
          <circle cx="114" cy="137" r="9" />
          <circle cx="140" cy="137" r="9" />
        </g>
      </svg>
    );
  }
  if (visualTheme === 'purple') {
    return (
      <svg className="product-svg" viewBox="0 0 220 230" aria-hidden="true">
        <rect x="39" y="64" width="142" height="127" rx="23" fill="#fff8ee" />
        <path
          d="m68 164 73-84m-50 97 68-77m-40 78 45-49"
          stroke="#ec6847"
          strokeWidth="12"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg className="product-svg" viewBox="0 0 220 230" aria-hidden="true">
      <ellipse cx="110" cy="124" rx="70" ry="58" fill="#ec6847" />
      <g fill="none" stroke="#b83f2a" strokeWidth="5" opacity=".7">
        <path d="M47 111c45-4 96 11 126 38" />
        <path d="M60 81c22 49 52 82 91 94" />
        <path d="M104 67c-9 48 10 93 43 116" />
      </g>
    </svg>
  );
}

export interface ProductCardProps {
  product: ProductSummary;
}

export function ProductCard({ product }: ProductCardProps) {
  const visualClass = VISUAL_CLASS_MAP[product.visualTheme] ?? 'visual-coral';
  const formattedPrice = formatVnd(product.priceVnd);
  const formattedOldPrice =
    product.compareAtPriceVnd !== undefined ? formatVnd(product.compareAtPriceVnd) : null;

  return (
    <article className="product-card" data-category={product.categorySlug}>
      <a
        href={`/products/${product.slug}`}
        className={`product-visual ${visualClass}`}
        aria-label={`Xem chi tiết ${product.name}`}
      >
        {product.tag ? <span className="product-tag">{product.tag}</span> : null}
        {product.imageUrl ? (
          <img
            src={product.imageUrl}
            alt={product.name}
            loading="lazy"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
              borderRadius: 'inherit',
            }}
          />
        ) : (
          renderProductArtwork(product.visualTheme)
        )}
        {product.imageUrl?.startsWith('/images/products/') && <span className="product-photo-note">Ảnh minh họa</span>}
        <span className="quick-add">Xem chi tiết • {formattedPrice}</span>
      </a>
      <div className="product-info">
        <div className="product-meta">
          <span>{product.categoryName}</span>
          <span className="rating">
            ★ {product.ratingAverage.toFixed(1)} ({product.ratingCount})
          </span>
        </div>
        <h3>
          <a href={`/products/${product.slug}`}>{product.name}</a>
        </h3>
        <div className="price-row">
          <span className="price money">{formattedPrice}</span>
          {formattedOldPrice ? <span className="old-price money">{formattedOldPrice}</span> : null}
        </div>
        <ProductCardAction product={product} />
      </div>
    </article>
  );
}
