'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd, type VisualTheme } from '@handmade/shared-types';
import { getGuestSessionId, getMemberSession, memberFetch } from '@/features/commerce/storefront-session';
import { LoginRequiredNotice } from '@/features/commerce/login-required-notice';
import { renderProductArtwork } from '@/features/catalog/product-card';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

interface FlashSaleItem {
  slug: string;
  name: string;
  categoryName: string;
  imageUrl?: string;
  originalPriceVnd: number;
  salePriceVnd: number;
  discountPercent: number;
  totalSlots: number;
  remainingSlots: number;
  ttlSeconds: number;
  redisKey: string;
}

interface LeaderboardItem {
  rank: number;
  slug: string;
  name: string;
  categoryName: string;
  priceVnd: number;
  imageUrl?: string;
  score: number;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const h = String(Math.floor(safe / 3600)).padStart(2, '0');
  const m = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function fallbackTheme(categoryName: string): VisualTheme {
  if (categoryName === 'Bộ kit DIY') return 'mint';
  if (categoryName === 'Dụng cụ') return 'purple';
  if (categoryName === 'Handmade') return 'yellow';
  return 'coral';
}

function getActorInfo() {
  const member = typeof window !== 'undefined' ? getMemberSession() : null;
  const guestId = typeof window !== 'undefined' ? getGuestSessionId() : 'guest-flash-demo';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (member) headers.Authorization = `Bearer ${member.accessToken}`;
  return {
    actorId: member?.user.id ?? guestId,
    ownerPath: member ? `user/${encodeURIComponent(member.user.id)}` : `guest/${encodeURIComponent(guestId)}`,
    headers,
  };
}

export function FlashSaleLeaderboard() {
  const [deals, setDeals] = useState<FlashSaleItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
  const [countdown, setCountdown] = useState<number>(6 * 3600);
  const [claimingSlug, setClaimingSlug] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loginRequiredSlug, setLoginRequiredSlug] = useState<string | null>(null);

  async function loadLiveRedisData() {
    try {
      const [fsRes, lbRes] = await Promise.all([
        fetch(`${API_BASE}/nosql-lab/flash-sale`, { cache: 'no-store' }),
        fetch(`${API_BASE}/nosql-lab/leaderboard?limit=6`, { cache: 'no-store' }),
      ]);
      if (fsRes.ok) {
        const fsJson = (await fsRes.json()) as { items: FlashSaleItem[] };
        setDeals(fsJson.items ?? []);
        if (fsJson.items?.[0]?.ttlSeconds) {
          setCountdown(fsJson.items[0].ttlSeconds);
        }
      }
      if (lbRes.ok) {
        const lbJson = (await lbRes.json()) as { items: LeaderboardItem[] };
        setLeaderboard(lbJson.items ?? []);
      }
    } catch {
      // ignore offline preview
    }
  }

  useEffect(() => {
    void loadLiveRedisData();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function handleClaimDeal(deal: FlashSaleItem) {
    if (getMemberSession()?.user.role !== 'customer') {
      setLoginRequiredSlug(deal.slug);
      setNotice(null);
      return;
    }
    setLoginRequiredSlug(null);
    setClaimingSlug(deal.slug);
    setNotice(null);
    const actor = getActorInfo();
    try {
      const claimRes = await memberFetch(`${API_BASE}/nosql-lab/flash-sale/claim`, {
        method: 'POST',
        headers: actor.headers,
        body: JSON.stringify({ slug: deal.slug }),
      });
      const claimData = (await claimRes.json()) as {
        remainingSlots?: number;
        message?: string;
      };
      if (!claimRes.ok) {
        setNotice(claimData.message ?? 'Không thể giữ suất Flash Sale.');
        return;
      }

      const cartRes = await memberFetch(`${API_BASE}/carts/${actor.ownerPath}/items`, {
        method: 'POST',
        headers: actor.headers,
        body: JSON.stringify({ productSlug: deal.slug, quantity: 1 }),
      });
      if (!cartRes.ok) throw new Error('Đã giữ suất ưu đãi, nhưng chưa thêm được vào giỏ. Vui lòng thử lại.');

      setNotice(
        `Đã giữ suất ưu đãi "${deal.name}" (${formatVnd(deal.salePriceVnd)}, còn ${claimData.remainingSlots} suất) và thêm vào giỏ hàng.`,
      );
      await loadLiveRedisData();
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setClaimingSlug(null);
    }
  }

  if (deals.length === 0 && leaderboard.length === 0) {
    return null;
  }

  return (
    <section className="section" id="flash-sale">
      <div className="container" style={{ display: 'grid', gap: '56px' }}>
        {/* Clean Flash Sale Block */}
        <div>
          <div className="section-head">
            <div>
              <span className="eyebrow">Ưu đãi giới hạn • Cập nhật thời gian thực</span>
              <h2>Flash Sale khung giờ vàng</h2>
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '10px',
                padding: '9px 16px',
                borderRadius: '999px',
                background: 'var(--ink)',
                color: '#fff',
                fontSize: '.86rem',
                fontWeight: 600,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              <span style={{ opacity: 0.78 }}>Kết thúc sau</span>
              <strong style={{ color: '#fde68a', fontSize: '.98rem' }}>
                {formatCountdown(countdown)}
              </strong>
            </div>
          </div>

          {notice ? (
            <div
              role="status"
              style={{
                marginBottom: '20px',
                padding: '12px 16px',
                borderRadius: '12px',
                background: '#e6f4ee',
                border: '1px solid #b7e1ce',
                color: '#1e6b52',
                fontSize: '.9rem',
                fontWeight: 600,
              }}
            >
              {notice}{' '}
              <a href="/cart" style={{ textDecoration: 'underline', marginLeft: '6px' }}>
                Mở giỏ hàng →
              </a>
            </div>
          ) : null}

          <div className="product-grid flash-sale-grid">
            {deals.map((deal) => {
              const pct = Math.round((deal.remainingSlots / Math.max(1, deal.totalSlots)) * 100);
              return (
                <article
                  key={deal.slug}
                  className="surface"
                  style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
                >
                  <div style={{ position: 'relative', aspectRatio: '4 / 3', background: '#f5f0ea', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                    {deal.imageUrl ? (
                      <img
                        src={deal.imageUrl}
                        alt={deal.name}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : renderProductArtwork(fallbackTheme(deal.categoryName))}
                    <span
                      style={{
                        position: 'absolute',
                        top: '12px',
                        left: '12px',
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background: 'var(--coral)',
                        color: '#fff',
                        fontWeight: 700,
                        fontSize: '.76rem',
                      }}
                    >
                      -{deal.discountPercent}%
                    </span>
                  </div>
                  <div style={{ padding: '16px', display: 'grid', gap: '10px', flex: 1 }}>
                    <a
                      href={`/products/${deal.slug}`}
                      style={{ fontWeight: 700, fontSize: '.96rem', lineHeight: 1.35 }}
                    >
                      {deal.name}
                    </a>
                    <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 8px' }}>
                      <span
                        className="money"
                        style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--coral-dark)' }}
                      >
                        {formatVnd(deal.salePriceVnd)}
                      </span>
                      <span
                        className="muted"
                        style={{ textDecoration: 'line-through', fontSize: '.82rem' }}
                      >
                        {formatVnd(deal.originalPriceVnd)}
                      </span>
                    </div>
                    <div style={{ display: 'grid', gap: '5px' }}>
                      <div
                        style={{
                          height: '6px',
                          borderRadius: '999px',
                          background: '#f1ebe4',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: 'var(--coral)',
                            borderRadius: '999px',
                          }}
                        />
                      </div>
                      <span className="muted" style={{ fontSize: '.78rem' }}>
                        Còn {deal.remainingSlots}/{deal.totalSlots} suất ưu đãi
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm btn-block"
                      disabled={deal.remainingSlots <= 0 || claimingSlug === deal.slug}
                      onClick={() => handleClaimDeal(deal)}
                      style={{ marginTop: 'auto' }}
                    >
                      {deal.remainingSlots <= 0
                        ? 'Đã hết suất'
                        : claimingSlug === deal.slug
                          ? 'Đang xử lý...'
                          : 'Săn ưu đãi ngay'}
                    </button>
                    {loginRequiredSlug === deal.slug && <LoginRequiredNotice returnTo="/#flash-sale" />}
                  </div>
                </article>
              );
            })}
          </div>
        </div>

        {/* Clean Top Ranked Leaderboard */}
        {leaderboard.length > 0 ? (
          <div>
            <div className="section-head">
              <div>
                <span className="eyebrow">Bảng xếp hạng trực tiếp</span>
                <h2>Sản phẩm được quan tâm nhiều nhất</h2>
              </div>
              <a className="btn btn-outline btn-sm" href="/studio">
                Thử Xưởng phối len →
              </a>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: '14px',
              }}
            >
              {leaderboard.map((item) => (
                <a
                  key={item.slug}
                  href={`/products/${item.slug}`}
                  className="surface"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '14px 16px',
                    transition: 'border-color .18s, transform .18s',
                  }}
                >
                  <span
                    style={{
                      width: '32px',
                      fontWeight: 800,
                      fontSize: '1.05rem',
                      color: item.rank <= 3 ? 'var(--coral-dark)' : 'var(--muted)',
                      fontVariantNumeric: 'tabular-nums',
                      flexShrink: 0,
                    }}
                  >
                    0{item.rank}
                  </span>
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      style={{
                        width: '50px',
                        height: '50px',
                        borderRadius: '10px',
                        objectFit: 'cover',
                        flexShrink: 0,
                      }}
                    />
                  ) : null}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: '.94rem',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.name}
                    </div>
                    <div className="muted" style={{ fontSize: '.82rem', marginTop: '2px' }}>
                      <span className="money">{formatVnd(item.priceVnd)}</span> • {item.score} lượt quan tâm
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
