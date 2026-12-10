'use client';

import React, { useEffect, useState } from 'react';
import { ChangePasswordInputSchema, ForgotPasswordInputSchema, formatVnd, type AuthSession, type OrderDetail, type ProductSummary, type VoucherDto } from '@handmade/shared-types';
import {
  clearMemberSession,
  getGuestSessionId,
  getMemberSession,
  memberFetch,
  saveMemberSession,
  safeReturnPath,
} from '../../../features/commerce/storefront-session';

const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

interface StoredUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  emailVerified?: boolean;
}

function getGuestActorId(): string {
  return typeof window === 'undefined' ? 'guest-default' : getGuestSessionId();
}

export default function AccountPage() {
  const [tab, setTab] = useState<'profile' | 'orders' | 'wishlist' | 'vouchers'>('profile');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [user, setUser] = useState<StoredUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderDetail[]>([]);
  const [wishlist, setWishlist] = useState<ProductSummary[]>([]);
  const [vouchers, setVouchers] = useState<VoucherDto[]>([]);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
      const ordRes = await memberFetch(`${API_BASE}/orders`, {
        headers: { Authorization: `Bearer ${activeToken}` },
        cache: 'no-store',
      }).catch(() => null);
      if (ordRes?.ok) {
        const ordJson = (await ordRes.json()) as { items?: OrderDetail[] };
        setOrders(ordJson.items ?? []);
      }
    }
  }

  useEffect(() => {
    const member = getMemberSession();
    if (member) {
      setToken(member.accessToken);
      setUser(member.user);
      void loadSharedData(member.user, member.accessToken);
    } else {
      void loadSharedData(null, null);
    }
  }, []);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const endpoint = authMode === 'login' ? 'auth/login' : 'auth/register';
      const payload =
        authMode === 'login'
          ? { email, password }
          : { fullName: fullName.trim() || 'Khách hàng Mây & Len', email, password };
      const res = await fetch(`${API_BASE}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        accessToken?: string;
        user?: StoredUser;
        message?: string | string[];
      };
      if (!res.ok || !json.accessToken || !json.user) {
        const msg = Array.isArray(json.message) ? json.message.join(', ') : json.message;
        setFeedback(msg ?? 'Thông tin đăng nhập chưa chính xác.');
        return;
      }
      if (json.user.role !== 'customer') {
        setFeedback('Vui lòng đăng nhập bằng tài khoản khách hàng.');
        return;
      }
      const mergeRes = await fetch(`${API_BASE}/carts/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${json.accessToken}` },
        body: JSON.stringify({ guestSessionId: getGuestSessionId(), userId: json.user.id }),
      }).catch(() => null);
      saveMemberSession(json as AuthSession);
      const next = safeReturnPath(new URLSearchParams(window.location.search).get('next'));
      if (next) {
        window.location.assign(next);
        return;
      }
      setToken(json.accessToken);
      setUser(json.user);
      setPassword('');
      setFeedback(mergeRes?.ok
        ? `Xin chào ${json.user.fullName}! Giỏ hàng của bạn đã được đồng bộ.`
        : `Xin chào ${json.user.fullName}! Đã đăng nhập, nhưng chưa thể đồng bộ giỏ hàng. Vui lòng thử lại sau.`);
      await loadSharedData(json.user, json.accessToken);
    } catch (error) {
      setFeedback((error as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  function handleLogout() {
    clearMemberSession();
    setToken(null);
    setUser(null);
    setOrders([]);
    setFeedback('Đã đăng xuất khỏi tài khoản.');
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

  return (
    <>
      <div className="page-hero">
        <div className="container">
          <div className="breadcrumbs">
            <a href="/">Trang chủ</a>
            <span>/</span>
            <span>Tài khoản &amp; Yêu thích</span>
          </div>
          <h1>Tài khoản của bạn</h1>
          <p>Quản lý hồ sơ cá nhân, theo dõi đơn hàng đã đặt, danh sách yêu thích và kho mã giảm giá.</p>
        </div>
      </div>

      <section className="section">
        <div className="container" style={{ display: 'grid', gap: '24px' }}>
          {/* Clean Horizontal Tabs */}
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            {[
              { id: 'profile', label: user ? `Hồ sơ (${user.fullName})` : 'Đăng nhập / Đăng ký' },
              { id: 'orders', label: `Đơn hàng của tôi (${orders.length})` },
              { id: 'wishlist', label: `Sản phẩm yêu thích (${wishlist.length})` },
              { id: 'vouchers', label: `Kho mã giảm giá (${vouchers.length})` },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={tab === item.id ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                onClick={() => setTab(item.id as typeof tab)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {feedback ? (
            <div
              role="status"
              style={{
                padding: '12px 16px',
                borderRadius: '12px',
                background: '#e6f4ee',
                border: '1px solid #b7e1ce',
                color: '#1e6b52',
                fontWeight: 600,
              }}
            >
              {feedback}
            </div>
          ) : null}

          {/* TAB 1: PROFILE / LOGIN */}
          {tab === 'profile' ? (
            user ? (
              <div className="surface" style={{ padding: '28px', display: 'grid', gap: '16px', maxWidth: '580px' }}>
                <span className="eyebrow">Thành viên Mây &amp; Len</span>
                <h2 style={{ margin: 0 }}>{user.fullName}</h2>
                <div className="muted">Email: <strong>{user.email}</strong></div>
                <div className="muted">Vai trò RBAC: <strong>{user.role.toUpperCase()}</strong></div>
                {user.emailVerified === false ? <div role="status">Email chưa được xác minh. Vui lòng kiểm tra hộp thư.
                  <button type="button" className="btn btn-outline btn-sm" onClick={async () => {
                    const res = await fetch(`${API_BASE}/auth/resend-verification`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email }) });
                    setFeedback(res.ok ? 'Đã gửi lại hướng dẫn xác minh email.' : 'Chưa thể gửi lại email lúc này.');
                  }}>Gửi lại email</button>
                </div> : null}
                <form onSubmit={async (event) => {
                  event.preventDefault();
                  const input = ChangePasswordInputSchema.safeParse({ currentPassword, newPassword });
                  if (!input.success) { setFeedback(input.error.issues[0]?.message ?? 'Mật khẩu không hợp lệ'); return; }
                  const response = await memberFetch(`${API_BASE}/auth/change-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) });
                  if (response.ok) { clearMemberSession(); setUser(null); setToken(null); setFeedback('Đã đổi mật khẩu. Vui lòng đăng nhập lại.'); }
                  else setFeedback('Không thể đổi mật khẩu. Kiểm tra mật khẩu hiện tại.');
                }} style={{ display: 'grid', gap: '8px' }}>
                  <h3>Đổi mật khẩu</h3>
                  <input aria-label="Mật khẩu hiện tại" type="password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
                  <input aria-label="Mật khẩu mới" type="password" required minLength={8} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                  <button type="submit" className="btn btn-outline btn-sm">Đổi mật khẩu</button>
                </form>
                <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
                  <a className="btn btn-primary btn-sm" href="/products">
                    Tiếp tục mua sắm
                  </a>
                  <button type="button" className="btn btn-outline btn-sm" onClick={handleLogout}>
                    Đăng xuất
                  </button>
                </div>
              </div>
            ) : (
              <form
                className="surface"
                onSubmit={handleAuthSubmit}
                style={{ padding: '28px', display: 'grid', gap: '16px', maxWidth: '480px' }}
              >
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className={authMode === 'login' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                    onClick={() => setAuthMode('login')}
                  >
                    Đăng nhập
                  </button>
                  <button
                    type="button"
                    className={authMode === 'register' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
                    onClick={() => setAuthMode('register')}
                  >
                    Tạo tài khoản mới
                  </button>
                </div>

                {authMode === 'register' ? (
                  <label style={{ display: 'grid', gap: '6px', fontSize: '.9rem', fontWeight: 600 }}>
                    Họ và tên
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nguyễn Minh Anh"
                      style={{ height: '42px', padding: '0 12px', borderRadius: '10px', border: '1px solid var(--line)' }}
                    />
                  </label>
                ) : null}

                <label style={{ display: 'grid', gap: '6px', fontSize: '.9rem', fontWeight: 600 }}>
                  Email
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ban@example.com"
                    style={{ height: '42px', padding: '0 12px', borderRadius: '10px', border: '1px solid var(--line)' }}
                  />
                </label>

                <label style={{ display: 'grid', gap: '6px', fontSize: '.9rem', fontWeight: 600 }}>
                  Mật khẩu (tối thiểu 8 ký tự)
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••"
                    style={{ height: '42px', padding: '0 12px', borderRadius: '10px', border: '1px solid var(--line)' }}
                  />
                </label>

                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting
                    ? 'Đang xử lý...'
                    : authMode === 'login'
                      ? 'Đăng nhập ngay'
                      : 'Đăng ký thành viên'}
                </button>
                {authMode === 'login' ? <button type="button" className="btn btn-outline btn-sm" onClick={async () => {
                  const input = ForgotPasswordInputSchema.safeParse({ email });
                  if (!input.success) { setFeedback('Nhập email hợp lệ để nhận liên kết đặt lại mật khẩu.'); return; }
                  const response = await fetch(`${API_BASE}/auth/forgot-password`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input.data) });
                  setFeedback(response.ok ? 'Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi.' : 'Vui lòng chờ rồi thử lại.');
                }}>Quên mật khẩu?</button> : null}
              </form>
            )
          ) : null}

          {/* TAB 2: ORDER HISTORY */}
          {tab === 'orders' ? (
            <div style={{ display: 'grid', gap: '14px' }}>
              {orders.length === 0 ? (
                <div className="surface" style={{ padding: '28px' }}>
                  <p className="muted" style={{ marginBottom: '12px' }}>
                    {user
                      ? 'Bạn chưa có đơn hàng nào. Khám phá bộ sưu tập len & đồ handmade ngay nhé!'
                      : 'Hãy đăng nhập để xem toàn bộ lịch sử đơn hàng của bạn, hoặc dùng tính năng Tra cứu đơn theo mã.'}
                  </p>
                  <a className="btn btn-primary btn-sm" href="/orders/track">
                    Tra cứu đơn theo mã →
                  </a>
                </div>
              ) : (
                orders.map((order) => (
                  <div
                    key={order.orderCode}
                    className="surface"
                    style={{ padding: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '14px' }}
                  >
                    <div>
                      <strong>{order.orderCode}</strong> • <span className="muted">{order.paymentMethod}</span>
                      <div className="muted" style={{ fontSize: '.86rem' }}>
                        {order.items.length} sản phẩm • Trạng thái: <strong>{order.status}</strong>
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
                        Xem tiến độ
                      </a>
                    </div>
                  </div>
                ))
              )}
            </div>
          ) : null}

          {/* TAB 3: REDIS WISHLIST */}
          {tab === 'wishlist' ? (
            wishlist.length === 0 ? (
              <div className="surface" style={{ padding: '28px' }}>
                <p className="muted" style={{ marginBottom: '12px' }}>
                  Danh sách yêu thích (lưu trên Redis) hiện đang trống. Bấm nút <strong>Lưu yêu thích</strong> trên trang sản phẩm để lưu lại nhé!
                </p>
                <a className="btn btn-primary btn-sm" href="/products">
                  Xem 20 sản phẩm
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
      </section>
    </>
  );
}
