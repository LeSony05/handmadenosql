'use client';

import React, { useEffect, useState } from 'react';
import { formatVnd, type OrderDetail, type ProductSummary, type ReturnRequest, type VoucherDto } from '@handmade/shared-types';
import { ReturnRequestForm } from '../../../features/commerce/return-request-form';
import {
  clearMemberSession,
  getGuestSessionId,
  getMemberSession,
  memberFetch,
  safeReturnPath,
} from '../../../features/commerce/storefront-session';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';

interface StoredUser {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  role: string;
}

function getGuestActorId(): string {
  return typeof window === 'undefined' ? 'guest-default' : getGuestSessionId();
}

export default function AccountPage() {
  const [tab, setTab] = useState<'profile' | 'orders' | 'wishlist' | 'vouchers'>('profile');
  const [user, setUser] = useState<StoredUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [returnRequests, setReturnRequests] = useState<ReturnRequest[]>([]);
  const [returnOrderCode, setReturnOrderCode] = useState<string | null>(null);
  const [wishlist, setWishlist] = useState<ProductSummary[]>([]);
  const [vouchers, setVouchers] = useState<VoucherDto[]>([]);

  const [feedback, setFeedback] = useState<string | null>(null);

  async function loadSharedData(activeUser: StoredUser | null, activeToken: string | null) {
    const [wlRes, vRes] = await Promise.all([
      activeUser ? memberFetch(`${API_BASE}/nosql-lab/wishlist`, { cache: 'no-store' }).catch(() => null) : null,
      fetch(`${API_BASE}/vouchers?activeOnly=true`, { cache: 'no-store' }).catch(() => null),
    ]);
    if (wlRes?.ok) {
      const wlJson = (await wlRes.json()) as { items?: ProductSummary[] };
      setWishlist(wlJson.items ?? []);
    }
    if (vRes?.ok) {
      const vJson = (await vRes.json()) as { items?: VoucherDto[] };
      setVouchers(vJson.items ?? []);
    }
    if (activeToken) {
      const [ordRes, returnsRes] = await Promise.all([memberFetch(`${API_BASE}/orders`, {
        headers: { Authorization: `Bearer ${activeToken}` },
        cache: 'no-store',
      }).catch(() => null), memberFetch(`${API_BASE}/returns`, { cache: 'no-store' }).catch(() => null)]);
      if (ordRes?.ok) {
        const ordJson = (await ordRes.json()) as { items?: OrderDetail[] };
        setOrders(ordJson.items ?? []);
      }
      if (returnsRes?.ok) setReturnRequests(((await returnsRes.json()) as { items?: ReturnRequest[] }).items ?? []);
    }
  }

  useEffect(() => {
    const member = getMemberSession();
    if (member) {
      const requestedTab = new URLSearchParams(window.location.search).get('tab');
      if (requestedTab === 'orders' || requestedTab === 'wishlist' || requestedTab === 'vouchers') setTab(requestedTab);
      setToken(member.accessToken);
      setUser(member.user);
      void loadSharedData(member.user, member.accessToken);
    } else {
      const params = new URLSearchParams(window.location.search);
      const next = safeReturnPath(params.get('next')) ?? '/account';
      const destination = params.get('mode') === 'register' ? '/register' : '/login';
      window.location.replace(`${destination}?next=${encodeURIComponent(next)}`);
    }
  }, []);

  function handleLogout() {
    clearMemberSession();
    setToken(null);
    setUser(null);
    setOrders([]);
    setReturnRequests([]);
    setFeedback('Đã đăng xuất khỏi tài khoản.');
    window.location.assign('/login?next=%2Faccount');
  }

  async function handleRemoveWishlist(slug: string) {
    if (!user) return;
    await memberFetch(`${API_BASE}/nosql-lab/wishlist/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ productSlug: slug }),
    });
    await loadSharedData(user, token);
  }

  async function cancelReturnRequest(id: string) {
    const response = await memberFetch(`${API_BASE}/returns/${encodeURIComponent(id)}/cancel`, { method: 'PATCH' });
    if (!response.ok) {
      const body = await response.json() as { message?: string };
      setFeedback(body.message ?? 'Không thể rút yêu cầu.');
      return;
    }
    setFeedback('Đã rút yêu cầu trước khi shop xử lý.');
    await loadSharedData(user, token);
  }

  if (!user) return null;

  const lastShippingAddress = orders[0]?.shippingAddress;
  const deliveryPhone = lastShippingAddress?.phone || user.phone;
  const deliveryAddress = lastShippingAddress
    ? [lastShippingAddress.street, lastShippingAddress.ward, lastShippingAddress.district, lastShippingAddress.city]
      .filter(Boolean).join(', ')
    : null;

  const tabCopy = {
    profile: { eyebrow: 'Hồ sơ cá nhân', title: 'Thông tin tài khoản', description: 'Xem thông tin tài khoản và địa chỉ nhận hàng bạn đã dùng.' },
    orders: { eyebrow: 'Lịch sử mua sắm', title: 'Đơn hàng của tôi', description: 'Theo dõi tiến độ, thanh toán và yêu cầu sau bán.' },
    wishlist: { eyebrow: 'Bộ sưu tập của bạn', title: 'Sản phẩm yêu thích', description: 'Những món đồ bạn đã lưu để xem lại sau.' },
    vouchers: { eyebrow: 'Ưu đãi dành cho bạn', title: 'Kho mã giảm giá', description: 'Chọn mã phù hợp cho đơn hàng tiếp theo.' },
  }[tab];

  return (
    <>
      <div className="account-hero">
        <div className="container account-hero-inner">
          <div>
          <div className="breadcrumbs account-breadcrumbs">
            <a href="/">Trang chủ</a>
            <span>/</span>
            <span>Tài khoản</span>
          </div>
          <span className="eyebrow">Góc thành viên</span>
          <h1>Tài khoản của bạn</h1>
          <p>Quản lý hồ sơ, đơn hàng và những món đồ bạn yêu thích tại Mây &amp; Len.</p>
          </div>
          <a className="btn btn-outline btn-sm" href="/products">Tiếp tục mua sắm <span aria-hidden="true">→</span></a>
        </div>
      </div>

      <section className="section account-section">
        <div className="container account-layout">
          <aside className="surface account-sidebar">
            <div className="account-sidebar-user">
              <span className="account-sidebar-avatar" aria-hidden="true">{user.fullName.trim().charAt(0).toLocaleUpperCase('vi-VN')}</span>
              <div><strong>{user.fullName}</strong><span>Thành viên Mây &amp; Len</span></div>
            </div>
            <nav className="account-nav" aria-label="Quản lý tài khoản">
            {[
              { id: 'profile', label: 'Hồ sơ của tôi', count: null },
              { id: 'orders', label: 'Đơn hàng', count: orders.length },
              { id: 'wishlist', label: 'Yêu thích', count: wishlist.length },
              { id: 'vouchers', label: 'Mã giảm giá', count: vouchers.length },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`account-nav-item${tab === item.id ? ' is-active' : ''}`}
                aria-current={tab === item.id ? 'page' : undefined}
                onClick={() => setTab(item.id as typeof tab)}
              >
                <span>{item.label}</span>{item.count !== null && <span className="account-nav-count">{item.count}</span>}
              </button>
            ))}
            </nav>
            <button type="button" className="account-sidebar-logout" onClick={handleLogout}>Đăng xuất</button>
          </aside>

          <div className="account-content">
            <div className="account-content-heading">
              <span className="eyebrow">{tabCopy.eyebrow}</span>
              <h2>{tabCopy.title}</h2>
              <p>{tabCopy.description}</p>
            </div>

          {feedback ? (
            <div role="status" className="account-feedback">
              {feedback}
            </div>
          ) : null}

          {/* TAB 1: PROFILE */}
          {tab === 'profile' ? (
              <div className="account-profile-grid">
                <section className="surface account-info-card" aria-label="Thông tin cá nhân">
                  <div className="account-info-head">
                    <span className="account-profile-avatar" aria-hidden="true">{user.fullName.trim().charAt(0).toLocaleUpperCase('vi-VN')}</span>
                    <div><span className="account-card-kicker">Thành viên Mây &amp; Len</span><h2>{user.fullName}</h2>
                      <p>Thông tin dùng để nhận cập nhật về đơn hàng.</p></div>
                  </div>
                  <dl className="account-details">
                    <div><dt>Họ và tên</dt><dd>{user.fullName}</dd></div>
                    <div><dt>Địa chỉ email</dt><dd>{user.email}</dd></div>
                    <div><dt>Số điện thoại</dt><dd>{deliveryPhone || 'Chưa có'}</dd></div>
                    <div><dt>Địa chỉ nhận hàng gần nhất</dt><dd>{deliveryAddress || 'Chưa có đơn hàng nào'}</dd></div>
                  </dl>
                  <p className="account-delivery-note">Bạn có thể thay đổi số điện thoại và địa chỉ khi đặt hàng.</p>
                </section>
              </div>
          ) : null}

          {/* TAB 2: ORDER HISTORY */}
          {tab === 'orders' ? (
            <div style={{ display: 'grid', gap: '14px' }}>
              {orders.length === 0 ? (
                <div className="surface" style={{ padding: '28px' }}>
                  <p className="muted" style={{ marginBottom: '12px' }}>
                    Bạn chưa có đơn hàng nào. Khám phá bộ sưu tập len & đồ handmade ngay nhé!
                  </p>
                  <a className="btn btn-primary btn-sm" href="/products">
                    Tiếp tục mua sắm →
                  </a>
                </div>
              ) : (
                orders.map((order) => (
                  <div
                    key={order.orderCode}
                    className="surface"
                    style={{ overflow: 'hidden' }}
                  >
                    <div style={{ padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}><div>
                      <strong>{order.items[0]?.productName ?? 'Đơn hàng của bạn'}{order.items.length > 1 ? ` và ${order.items.length - 1} sản phẩm khác` : ''}</strong>
                      <div className="muted" style={{ fontSize: '.86rem' }}>
                        Mã đơn: {order.orderCode} • {order.paymentMethod} • Trạng thái: <strong>{order.status}</strong>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <strong className="money" style={{ color: 'var(--coral-dark)', fontSize: '1.05rem' }}>
                        {formatVnd(order.totalVnd)}
                      </strong>
                      <a
                        className="btn btn-outline btn-sm"
                        href={`/orders/track?code=${encodeURIComponent(order.orderCode)}`}
                      >
                        Xem chi tiết
                      </a>
                      {['DELIVERED', 'COMPLETED'].includes(order.status) && <button type="button" className="btn btn-outline btn-sm"
                        onClick={() => setReturnOrderCode((current) => current === order.orderCode ? null : order.orderCode)}>
                        Yêu cầu đổi trả
                      </button>}
                    </div>
                    </div>
                    {returnRequests.filter((item) => item.orderCode === order.orderCode).map((item) => <p key={item.id}
                      style={{ margin: '0 20px 12px' }} role="status">Yêu cầu {item.kind}: <strong>{item.status}</strong>
                      {item.status === 'PENDING' && <button type="button" className="btn btn-outline btn-sm"
                        onClick={() => void cancelReturnRequest(item.id)}>Rút yêu cầu</button>}</p>)}
                    {returnOrderCode === order.orderCode && <ReturnRequestForm order={order}
                      onSubmitted={() => loadSharedData(user, token)} />}
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* TAB 3: WISHLIST */}
          {tab === 'wishlist' ? (
            wishlist.length === 0 ? (
              <div className="surface" style={{ padding: '28px' }}>
                <a className="btn btn-primary btn-sm" href="/products">
                  Khám phá sản phẩm
                </a>
              </div>
            ) : (
              <div className="product-grid">
                {wishlist.map((prod) => (
                  <article key={prod.slug} className="surface" style={{ overflow: 'hidden', display: 'grid' }}>
                    {prod.imageUrl ? (
                      <img
                        src={prod.imageUrl}
                        alt={prod.name}
                        style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }}
                      />
                    ) : null}
                    <div style={{ padding: '14px', display: 'grid', gap: '8px' }}>
                      <a href={`/products/${prod.slug}`} style={{ fontWeight: 700 }}>{prod.name}</a>
                      <span className="money" style={{ fontWeight: 800, color: 'var(--coral-dark)' }}>
                        {formatVnd(prod.priceVnd)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => handleRemoveWishlist(prod.slug)}
                      >
                        Bỏ yêu thích
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : null}

          {/* TAB 4: ACTIVE VOUCHERS */}
          {tab === 'vouchers' ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '16px' }}>
              {vouchers.map((v) => (
                <div
                  key={v.id}
                  className="surface"
                  style={{ padding: '20px', display: 'grid', gap: '8px', borderLeft: '4px solid var(--coral)' }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: '1.1rem', letterSpacing: '.04em' }}>{v.code}</strong>
                    <span style={{ fontSize: '.78rem', fontWeight: 700, color: 'var(--success)' }}>Đang áp dụng</span>
                  </div>
                  <p className="muted" style={{ fontSize: '.88rem', margin: 0 }}>{v.description}</p>
                  <div style={{ fontSize: '.8rem' }} className="muted">
                    Đơn tối thiểu: <strong className="money">{formatVnd(v.minOrderVnd)}</strong>
                  </div>
                  <a className="btn btn-outline btn-sm" href="/cart" style={{ marginTop: '4px', width: 'fit-content' }}>
                    Dùng ngay tại Giỏ hàng →
                  </a>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        </div>
      </section>
    </>
  );
}
