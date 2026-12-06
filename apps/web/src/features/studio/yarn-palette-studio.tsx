'use client';

import React, { useMemo, useState } from 'react';
import { formatVnd, type ProductSummary } from '@handmade/shared-types';
import { getGuestSessionId, getMemberSession } from '@/features/commerce/storefront-session';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

type CraftProjectId = 'scarf' | 'daisy_bag' | 'cardigan' | 'amigurumi';
type CraftSizeId = 'S' | 'M' | 'L';

interface CraftProjectPreset {
  id: CraftProjectId;
  name: string;
  tagline: string;
  baseSkeins: Record<CraftSizeId, number>;
  recommendedHookMm: string;
  estimatedHours: Record<CraftSizeId, string>;
}

const CRAFT_PROJECTS: CraftProjectPreset[] = [
  {
    id: 'scarf',
    name: 'Khăn choàng len Đà Lạt',
    tagline: 'Mềm mịn, giữ ấm cổ, dễ móc sọc màu Pastel',
    baseSkeins: { S: 3, M: 4, L: 6 },
    recommendedHookMm: 'Kim móc 4.0mm',
    estimatedHours: { S: '4 – 5 giờ', M: '6 – 7 giờ', L: '8 – 10 giờ' },
  },
  {
    id: 'daisy_bag',
    name: 'Túi tote hoa cúc móc tay',
    tagline: 'Đứng phom chắc chắn, phối 2–3 màu nổi bật',
    baseSkeins: { S: 2, M: 3, L: 4 },
    recommendedHookMm: 'Kim móc 3.5mm',
    estimatedHours: { S: '5 – 6 giờ', M: '7 – 8 giờ', L: '9 – 11 giờ' },
  },
  {
    id: 'cardigan',
    name: 'Áo khoác Cardigan len mềm',
    tagline: 'Cần đồng bộ mã lô nhuộm (Dye Lot) tuyệt đối',
    baseSkeins: { S: 6, M: 8, L: 10 },
    recommendedHookMm: 'Kim móc 4.5mm – 5.0mm',
    estimatedHours: { S: '18 – 22 giờ', M: '24 – 28 giờ', L: '30 – 36 giờ' },
  },
  {
    id: 'amigurumi',
    name: 'Thú bông Amigurumi tặng bé',
    tagline: 'Sợi Milk Cotton an toàn, phối màu thân & phụ kiện',
    baseSkeins: { S: 2, M: 3, L: 4 },
    recommendedHookMm: 'Kim móc 2.5mm – 3.0mm',
    estimatedHours: { S: '3 – 4 giờ', M: '5 – 6 giờ', L: '7 – 8 giờ' },
  },
];

interface PaletteSwatch {
  id: string;
  name: string;
  hex: string;
  dyeLot: string;
  productSlug: string;
}

const PALETTE_SWATCHES: PaletteSwatch[] = [
  { id: 'cream', name: 'Kem sữa Đà Lạt', hex: '#F6E7D8', dyeLot: 'LOT-2026-04A', productSlug: 'len-milk-cotton-125g' },
  { id: 'coral', name: 'Cam san hô ấm', hex: '#EC6847', dyeLot: 'LOT-2026-04B', productSlug: 'len-milk-cotton-125g' },
  { id: 'blush', name: 'Hồng phấn Pastel', hex: '#F4ACB7', dyeLot: 'LOT-2026-05A', productSlug: 'len-nhung-dua-pastel-100g' },
  { id: 'sage', name: 'Xanh bơ dịu nhẹ', hex: '#9DC08B', dyeLot: 'LOT-2026-05B', productSlug: 'len-nhung-dua-pastel-100g' },
  { id: 'lavender', name: 'Tím oải hương', hex: '#B8A9C9', dyeLot: 'LOT-2026-06A', productSlug: 'len-nhung-dua-pastel-100g' },
  { id: 'butter', name: 'Vàng bơ hoa cúc', hex: '#F9DC5C', dyeLot: 'LOT-2026-06C', productSlug: 'len-milk-cotton-125g' },
  { id: 'sky', name: 'Xanh mây trời', hex: '#90CAF9', dyeLot: 'LOT-2026-07A', productSlug: 'len-milk-cotton-125g' },
  { id: 'cocoa', name: 'Nâu cacao ấm', hex: '#A47551', dyeLot: 'LOT-2026-07B', productSlug: 'len-milk-cotton-125g' },
];

function getStudioActor() {
  const member = typeof window !== 'undefined' ? getMemberSession() : null;
  const guestId = typeof window !== 'undefined' ? getGuestSessionId() : 'guest-studio-demo';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (member) headers.Authorization = `Bearer ${member.accessToken}`;
  return {
    actorId: member?.user.id ?? guestId,
    ownerPath: member ? `user/${encodeURIComponent(member.user.id)}` : `guest/${encodeURIComponent(guestId)}`,
    headers,
  };
}

export interface YarnPaletteStudioProps {
  products: ProductSummary[];
}

export function YarnPaletteStudio({ products }: YarnPaletteStudioProps) {
  const [projectId, setProjectId] = useState<CraftProjectId>('scarf');
  const [sizeId, setSizeId] = useState<CraftSizeId>('M');
  const [selectedColorIds, setSelectedColorIds] = useState<string[]>([
    'cream',
    'coral',
    'sage',
  ]);
  const [includeHook, setIncludeHook] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const project = CRAFT_PROJECTS.find((p) => p.id === projectId) ?? CRAFT_PROJECTS[0];
  const selectedSwatches = useMemo(
    () => PALETTE_SWATCHES.filter((s) => selectedColorIds.includes(s.id)),
    [selectedColorIds],
  );

  const totalSkeins = project.baseSkeins[sizeId];
  const totalGrams = totalSkeins * 125;

  const productBySlug = useMemo(
    () => new Map(products.map((p) => [p.slug, p])),
    [products],
  );

  const hookProduct =
    productBySlug.get('bo-kim-moc-can-nhua-deo-9-co') ??
    products.find((p) => p.categorySlug === 'dung-cu');

  const skeinPlan = useMemo(() => {
    const swatches = selectedSwatches.length > 0 ? selectedSwatches : [PALETTE_SWATCHES[0]];
    const basePerColor = Math.floor(totalSkeins / swatches.length);
    const remainder = totalSkeins % swatches.length;
    return swatches.map((sw, idx) => {
      const qty = basePerColor + (idx < remainder ? 1 : 0);
      const matched =
        productBySlug.get(sw.productSlug) ??
        products.find((p) => p.categorySlug === 'len-soi');
      const unitPrice = matched?.priceVnd ?? 35000;
      return {
        swatch: sw,
        quantity: Math.max(1, qty),
        productSlug: matched?.slug ?? 'len-milk-cotton-125g',
        productName: matched?.name ?? 'Len Milk Cotton 125g',
        unitPriceVnd: unitPrice,
      };
    });
  }, [selectedSwatches, totalSkeins, productBySlug, products]);

  const comboTotalVnd =
    skeinPlan.reduce((sum, line) => sum + line.unitPriceVnd * line.quantity, 0) +
    (includeHook && hookProduct ? hookProduct.priceVnd : 0);

  function toggleColor(id: string) {
    setSelectedColorIds((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev; // Keep at least 1 color
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), id];
      }
      return [...prev, id];
    });
  }

  async function handleAddComboToRedisCart() {
    setSubmitting(true);
    setFeedback(null);
    const actor = getStudioActor();

    try {
      const qtyBySlug = new Map<string, number>();
      for (const line of skeinPlan) {
        qtyBySlug.set(line.productSlug, (qtyBySlug.get(line.productSlug) ?? 0) + line.quantity);
      }
      if (includeHook && hookProduct) {
        qtyBySlug.set(hookProduct.slug, (qtyBySlug.get(hookProduct.slug) ?? 0) + 1);
      }

      for (const [slug, quantity] of qtyBySlug.entries()) {
        await fetch(`${API_BASE}/carts/${actor.ownerPath}/items`, {
          method: 'POST',
          headers: actor.headers,
          body: JSON.stringify({ productSlug: slug, quantity }),
        });
        await fetch(`${API_BASE}/nosql-lab/leaderboard/bump`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ productSlug: slug, delta: quantity }),
        }).catch(() => undefined);
      }

      await fetch(`${API_BASE}/activity`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorId: actor.actorId,
          actionType: 'ADD_TO_CART',
          productSlug: skeinPlan[0]?.productSlug ?? 'len-milk-cotton-125g',
          metadata: {
            source: 'yarn-palette-studio',
            project: project.name,
            size: sizeId,
            colors: selectedSwatches.map((s) => `${s.name} (${s.dyeLot})`),
            totalSkeins,
          },
        }),
      }).catch(() => undefined);

      setFeedback(
        `Đã thêm trọn bộ ${totalSkeins} cuộn len (đồng bộ Dye Lot)${includeHook && hookProduct ? ` + ${hookProduct.name}` : ''} vào giỏ hàng.`,
      );
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  const previewColors =
    selectedSwatches.length > 0 ? selectedSwatches.map((s) => s.hex) : ['#F6E7D8'];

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
            <span className="eyebrow">Bước 1 • Chọn sản phẩm muốn đan/móc</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '10px' }}>
              {CRAFT_PROJECTS.map((item) => {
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
              Bước 3 • Phối bảng màu len (chọn 1–4 màu • Tự khớp mã Lô nhuộm Dye Lot)
            </span>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))',
                gap: '10px',
                marginTop: '10px',
              }}
            >
              {PALETTE_SWATCHES.map((sw) => {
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
                      <small className="muted" style={{ fontSize: '.7rem' }}>{sw.dyeLot}</small>
                    </span>
                  </button>
                );
              })}
            </div>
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
              Kèm dụng cụ khuyên dùng: <strong>{hookProduct?.name ?? 'Bộ kim móc 9 cỡ'}</strong> (
              {project.recommendedHookMm}) —{' '}
              <span className="money">{formatVnd(hookProduct?.priceVnd ?? 85000)}</span>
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
            <span className="status done">{totalSkeins} cuộn • {totalGrams}g</span>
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
            <strong>Định mức nguyên liệu tự động (cam kết cùng lô nhuộm):</strong>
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
                    <strong>{line.swatch.name}</strong> ({line.swatch.dyeLot}) × {line.quantity} cuộn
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
            <span style={{ fontWeight: 700 }}>Tổng chi phí trọn bộ:</span>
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
              <a href="/cart" style={{ textDecoration: 'underline', marginLeft: '6px' }}>
                Mở giỏ hàng &amp; Đặt đơn →
              </a>
            </div>
          ) : null}

          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting}
            onClick={handleAddComboToRedisCart}
            style={{ width: '100%', justifyContent: 'center', padding: '14px 20px', fontSize: '1rem' }}
          >
            {submitting
              ? 'Đang thêm vào giỏ hàng...'
              : 'Thêm trọn bộ nguyên liệu vào giỏ hàng (1 click)'}
          </button>
        </div>
      </div>
    </div>
  );
}
