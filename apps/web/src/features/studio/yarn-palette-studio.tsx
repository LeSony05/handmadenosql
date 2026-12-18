'use client';

import React, { useMemo, useState } from 'react';
import { formatVnd, type ProductSummary, type StudioProject } from '@handmade/shared-types';
import { getMemberSession, memberFetch } from '../commerce/storefront-session';
import { LoginRequiredNotice } from '../commerce/login-required-notice';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

type CraftSizeId = 'S' | 'M' | 'L';

interface PaletteSwatch {
  id: string;
  name: string;
  hex: string;
  dyeLot?: string;
  productSlug: string;
  variantSku: string;
  unitPriceVnd: number;
  stock: number;
}

export interface YarnPaletteStudioProps {
  products: ProductSummary[];
  projects: StudioProject[];
}

export function YarnPaletteStudio({ products, projects }: YarnPaletteStudioProps) {
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [sizeId, setSizeId] = useState<CraftSizeId>('M');
  const [selectedColorIds, setSelectedColorIds] = useState<string[]>([]);
  const [includeHook, setIncludeHook] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const [requiresLogin, setRequiresLogin] = useState(false);

  const project = projects.find((p) => p.id === projectId) ?? projects[0]!;
  const paletteSwatches = useMemo<PaletteSwatch[]>(() => products
    .filter((product) => product.status === 'active' && product.stock > 0 &&
      (product.productType === 'yarn' || product.categorySlug === 'len-soi'))
    .flatMap((product) => (product.variantOptions ?? [])
      .filter((variant) => variant.stock > 0 && variant.colorHex &&
        new RegExp(`^${project.yarnWeightGrams}\\s*g$`, 'i').test(variant.weightOrSize.trim()))
      .map((variant) => ({
        id: variant.sku, name: `${product.name} · ${variant.color} · ${variant.weightOrSize}`,
        hex: variant.colorHex!, dyeLot: variant.dyeLot, productSlug: product.slug,
        variantSku: variant.sku, unitPriceVnd: variant.priceVnd, stock: variant.stock,
      }))), [products, project.yarnWeightGrams]);
  const selectedSwatches = useMemo(
    () => {
      const selected = paletteSwatches.filter((swatch) => selectedColorIds.includes(swatch.id));
      return (selected.length ? selected : paletteSwatches.slice(0, 1)).slice(0, project.baseSkeins[sizeId]);
    },
    [paletteSwatches, selectedColorIds, project, sizeId],
  );

  const totalSkeins = project.baseSkeins[sizeId];

  const productBySlug = useMemo(
    () => new Map(products.map((p) => [p.slug, p])),
    [products],
  );

  const hookProduct =
    (project.recommendedToolSlug ? [productBySlug.get(project.recommendedToolSlug)]
      : [productBySlug.get('bo-kim-moc-can-nhua-deo-9-co'), ...products.filter((p) => p.categorySlug === 'dung-cu')])
      .find((product) => product?.status === 'active' && product.stock > 0 &&
        (!product.variantOptions?.length || product.variantOptions.some((variant) => variant.stock > 0)));
  const hookVariant = hookProduct?.variantOptions?.find((variant) => variant.stock > 0);
  const hookPriceVnd = hookVariant?.priceVnd ?? hookProduct?.priceVnd ?? 0;

  const skeinPlan = useMemo(() => {
    const swatches = selectedSwatches;
    if (!swatches.length) return [];
    const basePerColor = Math.floor(totalSkeins / swatches.length);
    const remainder = totalSkeins % swatches.length;
    return swatches.map((sw, idx) => {
      const qty = basePerColor + (idx < remainder ? 1 : 0);
      return {
        swatch: sw,
        quantity: qty,
        productSlug: sw.productSlug,
        variantSku: sw.variantSku,
        unitPriceVnd: sw.unitPriceVnd,
      };
    });
  }, [selectedSwatches, totalSkeins]);

  const comboTotalVnd =
    skeinPlan.reduce((sum, line) => sum + line.unitPriceVnd * line.quantity, 0) +
    (includeHook ? hookPriceVnd : 0);
  const unavailable = !skeinPlan.length || skeinPlan.some((line) => line.quantity > line.swatch.stock) ||
    (includeHook && !hookProduct);

  function toggleColor(id: string) {
    setSelectedColorIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Keep at least 1 color
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= Math.min(project.maxColors, totalSkeins)) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  }

  async function handleAddComboToRedisCart() {
    if (unavailable) { setFeedback('Một màu len hoặc dụng cụ đã hết hàng. Vui lòng chọn lại.'); return; }
    const member = getMemberSession();
    if (member?.user.role !== 'customer') {
      setFeedback(null);
      setRequiresLogin(true);
      return;
    }
    setRequiresLogin(false);
    setSubmitting(true);
    setFeedback(null);
    setAdded(false);

    try {
      const ownerPath = `user/${encodeURIComponent(member.user.id)}`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      headers.Authorization = `Bearer ${member.accessToken}`;
      for (const line of skeinPlan) {
        const response = await memberFetch(`${API_BASE}/carts/${ownerPath}/items`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ productSlug: line.productSlug, variantSku: line.variantSku, quantity: line.quantity }),
        });
        if (!response.ok) throw new Error('Chưa thêm đủ nguyên liệu. Vui lòng kiểm tra giỏ trước khi thử lại.');
      }
      if (includeHook && hookProduct) {
        const response = await memberFetch(`${API_BASE}/carts/${ownerPath}/items`, {
          method: 'POST', headers,
          body: JSON.stringify({ productSlug: hookProduct.slug,
            ...(hookVariant ? { variantSku: hookVariant.sku } : {}),
            quantity: 1 }),
        });
        if (!response.ok) throw new Error('Chưa thêm đủ dụng cụ. Vui lòng kiểm tra giỏ trước khi thử lại.');
      }

      await fetch(`${API_BASE}/activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: member.user.id,
          actionType: 'ADD_TO_CART',
          productSlug: skeinPlan[0]!.productSlug,
          metadata: {
            source: 'yarn-palette-studio',
            project: project.name,
            size: sizeId,
            colors: selectedSwatches.map((s) => `${s.name}${s.dyeLot ? ` (${s.dyeLot})` : ''}`),
            totalSkeins,
          },
        }),
      }).catch(() => undefined);

      setFeedback(`Đã thêm ${totalSkeins} cuộn len${includeHook && hookProduct ? ` và ${hookProduct.name}` : ''} vào giỏ hàng.`);
      setAdded(true);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const previewColors = selectedSwatches.length > 0 ? selectedSwatches.map((s) => s.hex) : ['#E8DED2'];

  return (
    <div className="container section" style={{ display: 'grid', gap: '28px' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
          gap: '24px',
          alignItems: 'start',
        }}
      >
        {/* Left: Interactive Configurator */}
        <div className="surface" style={{ padding: '24px', borderRadius: 'var(--radius-lg)', display: 'grid', gap: '22px' }}>
          <div>
            <span className="eyebrow">Bước 1 • Chọn món bạn muốn tự đan hoặc móc</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
              {projects.map((item) => {
                const active = item.id === projectId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setProjectId(item.id)}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: '14px',
                      cursor: 'pointer',
                      border: active ? '2px solid #ec6847' : '1px solid var(--line)',
                      background: active ? '#fff4e9' : '#fff',
                    }}
                  >
                    <strong style={{ display: 'block', fontSize: '.95rem' }}>{item.name}</strong>
                    <span className="muted" style={{ fontSize: '.78rem' }}>{item.tagline}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="eyebrow">Bước 2 • Chọn kích cỡ</span>
            <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
              {(['S', 'M', 'L'] as CraftSizeId[]).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSizeId(sz)}
                  className={sz === sizeId ? 'btn btn-primary' : 'btn btn-outline'}
                  style={{ flex: 1, justifyContent: 'center' }}
                >
                  Cỡ {sz} ({project.baseSkeins[sz]} cuộn)
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="eyebrow">
              Bước 3 • Chọn màu len {project.yarnWeightGrams}g đang có tại tiệm (tối đa {project.maxColors} màu)
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))',
                gap: '10px',
                marginTop: '10px',
              }}
            >
              {paletteSwatches.map((sw) => {
                const picked = selectedColorIds.includes(sw.id);
                return (
                  <button
                    key={sw.id}
                    type="button"
                    onClick={() => toggleColor(sw.id)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 10px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      border: picked ? '2px solid #1b365d' : '1px solid var(--line)',
                      background: picked ? '#f0f5ff' : '#fff',
                      textAlign: 'left',
                    }}
                  >
                    <span
                      style={{
                        width: '26px',
                        height: '26px',
                        borderRadius: '50%',
                        background: sw.hex,
                        border: '1px solid rgba(0,0,0,0.18)',
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ lineHeight: 1.2 }}>
                      <strong style={{ fontSize: '.82rem', display: 'block' }}>{sw.name}</strong>
                      <small className="muted" style={{ fontSize: '.7rem' }}>
                        {sw.dyeLot ? `Lô ${sw.dyeLot} · ` : ''}Còn {sw.stock} cuộn · {formatVnd(sw.unitPriceVnd)}
                      </small>
                    </span>
                  </button>
                );
              })}
            </div>
            {!paletteSwatches.length && <p className="muted">Chưa có màu len còn hàng để phối. Vui lòng quay lại sau.</p>}
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              padding: '12px 14px',
              borderRadius: '12px',
              background: '#f8fafc',
              border: '1px solid var(--line)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={includeHook}
              onChange={(e) => setIncludeHook(e.target.checked)}
            />
            <span>
              Kèm dụng cụ khuyên dùng: <strong>{hookProduct?.name ?? 'Chưa có dụng cụ'}</strong> (
              {project.recommendedHookMm}) —{' '}
              <span className="money">{hookProduct ? formatVnd(hookPriceVnd) : 'Tạm hết hàng'}</span>
            </span>
          </label>
        </div>

        {/* Right: Live Knit Preview + Auto Calculation + 1-Click Redis Combo */}
        <div className="surface" style={{ padding: '24px', borderRadius: 'var(--radius-lg)', display: 'grid', gap: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <span className="eyebrow">Xem trước bản phối trực quan</span>
              <h2 style={{ margin: '2px 0 0' }}>{project.name} (Cỡ {sizeId})</h2>
            </div>
            <span className="status done">Ước tính {totalSkeins} cuộn</span>
          </div>

          {/* Live SVG Knit/Crochet Stripe Preview */}
          <div
            style={{
              borderRadius: '18px',
              padding: '20px',
              background: '#fffaf4',
              border: '1px dashed #d6c5b3',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <svg viewBox="0 0 360 170" style={{ width: '100%', maxWidth: '360px', height: 'auto' }} role="img" aria-label="Bản xem trước phối màu len">
              {/* Woven knit stripes using user's exact selected colors */}
              {Array.from({ length: 12 }).map((_, idx) => {
                const fill = previewColors[idx % previewColors.length];
                const x = 18 + idx * 27;
                return (
                  <g key={idx}>
                    <rect x={x} y={24} width={25} height={112} rx={6} fill={fill} stroke="rgba(0,0,0,0.08)" />
                    <path
                      d={`M${x + 6} 34 L${x + 19} 46 M${x + 19} 34 L${x + 6} 46 M${x + 6} 66 L${x + 19} 78 M${x + 19} 66 L${x + 6} 78 M${x + 6} 98 L${x + 19} 110 M${x + 19} 98 L${x + 6} 110`}
                      stroke="rgba(255,255,255,0.45)"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
              {/* Fringe tassels */}
              {Array.from({ length: 12 }).map((_, idx) => (
                <line
                  key={`t-${idx}`}
                  x1={30 + idx * 27}
                  y1={136}
                  x2={30 + idx * 27}
                  y2={156}
                  stroke={previewColors[idx % previewColors.length]}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
              ))}
            </svg>
            <span className="muted" style={{ fontSize: '.82rem', marginTop: '6px' }}>
              Thời gian hoàn thiện dự kiến: <strong>{project.estimatedHours[sizeId]}</strong> • Dụng cụ:{' '}
              <strong>{project.recommendedHookMm}</strong>
            </span>
          </div>

          {/* Calculated BOM Table */}
          <div style={{ display: 'grid', gap: '8px' }}>
            <strong>Ước tính nguyên liệu theo mẫu và kích cỡ:</strong>
            <p className="muted" style={{ margin: 0 }}>Số cuộn {project.yarnWeightGrams}g là ước tính. Tồn và lô nhuộm được kiểm tra lại khi đặt hàng; lượng len thực dùng có thể thay đổi.</p>
            {skeinPlan.map((line) => (
              <div
                key={line.swatch.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  borderRadius: '10px',
                  background: '#f8fafc',
                  border: '1px solid var(--line)',
                  fontSize: '.9rem',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span
                    style={{
                      width: '16px',
                      height: '16px',
                      borderRadius: '50%',
                      background: line.swatch.hex,
                      border: '1px solid rgba(0,0,0,0.2)',
                    }}
                  />
                  <span>
                    <strong>{line.swatch.name}</strong>{line.swatch.dyeLot ? ` · Lô ${line.swatch.dyeLot}` : ''} × {line.quantity} cuộn
                  </span>
                </span>
                <span className="money">{formatVnd(line.unitPriceVnd * line.quantity)}</span>
              </div>
            ))}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingTop: '10px',
              borderTop: '1px solid var(--line)',
            }}
          >
            <span style={{ fontWeight: 700 }}>Giá nguyên liệu dự kiến:</span>
            <span className="money" style={{ fontSize: '1.35rem', fontWeight: 900, color: '#ec6847' }}>
              {formatVnd(comboTotalVnd)}
            </span>
          </div>

          {feedback ? (
            <div
              role="status"
              style={{
                padding: '12px 14px',
                borderRadius: '12px',
                background: '#ecfdf5',
                border: '1px solid #6ee7b7',
                color: '#065f46',
                fontWeight: 600,
              }}
            >
              {feedback}{' '}
              {added && <a href="/cart" style={{ textDecoration: 'underline', marginLeft: '6px' }}>
                Mở giỏ hàng →
              </a>}
            </div>
          ) : null}
          {requiresLogin && <LoginRequiredNotice returnTo="/studio" />}

          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting || unavailable}
            onClick={handleAddComboToRedisCart}
            style={{ width: '100%', justifyContent: 'center', padding: '14px 20px', fontSize: '1rem' }}
          >
            {submitting
              ? 'Đang thêm vào giỏ hàng...'
              : unavailable ? 'Chọn màu len còn đủ hàng' : 'Thêm nguyên liệu đã chọn vào giỏ'}
          </button>
        </div>
      </div>
    </div>
  );
}
