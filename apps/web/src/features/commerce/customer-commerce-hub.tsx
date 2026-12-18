'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CreateOrderInputSchema,
  formatVnd,
  orderStatusLabel,
  MAX_REVIEW_PHOTO_BYTES,
  type ActivityEvent,
  type AuthSession,
  type CartSnapshot,
  type OrderDetail,
  type OrderPreview,
  type RecommendationResponse,
  type SavedAddress,
  type ShippingQuote,
  type VoucherDto,
} from '@handmade/shared-types';
import { ensureGuestCartSession, getGuestSessionId, getMemberSession, memberFetch } from './storefront-session';
import { cartLineKey, clearCheckoutSelection, getCheckoutSelection } from './cart-selection';
import { ReturnRequestForm } from './return-request-form';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000/api/v1';
const DIVISIONS_API_BASE = 'https://tinhthanhpho.com/api/v1';

type Division = { code: string; name: string };

function normalizeDivisionName(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/^(tinh|thanh pho|tp)\.?\s+/, '').replace(/[^a-z0-9]/g, '');
}

function parseDivisions(value: unknown): Division[] {
  if (!value || typeof value !== 'object' || !('data' in value) || !Array.isArray(value.data))
    throw new Error('Danh sách địa chỉ không hợp lệ.');
  return value.data.filter((item): item is { code: string; name: string; type: string } =>
    typeof item === 'object' && item !== null && typeof item.code === 'string' &&
    typeof item.name === 'string' && typeof item.type === 'string')
    .map((item) => ({ code: item.code, name: `${item.type} ${item.name}` }));
}

function DivisionSearch({ id, label, value, options, placeholder, disabled = false, onSelect, onClear }: {
  id: string;
  label: string;
  value: string;
  options: Division[];
  placeholder: string;
  disabled?: boolean;
  onSelect: (division: Division) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const matches = searching && query.trim()
    ? options.filter((option) => normalizeDivisionName(option.name).includes(normalizeDivisionName(query)))
    : options;

  useEffect(() => { if (!searching) setQuery(value); }, [value, searching]);

  function choose(division: Division) {
    setQuery(division.name);
    setSearching(false);
    setOpen(false);
    onSelect(division);
  }

  return <div className="checkout-division" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
      setSearching(false);
      setQuery(value);
    }
  }}>
    <label htmlFor={`${id}-search`}>{label}</label>
    <div className="checkout-division-control">
      <input id={`${id}-search`} role="combobox" aria-label={label} aria-autocomplete="list"
        aria-expanded={open} aria-controls={`${id}-options`}
        aria-activedescendant={open && matches[activeIndex] ? `${id}-option-${activeIndex}` : undefined}
        autoComplete="off" value={query} placeholder={placeholder} disabled={disabled}
        onFocus={(event) => {
          setSearching(false);
          setActiveIndex(0);
          setOpen(options.length > 0);
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          setSearching(true);
          setActiveIndex(0);
          setOpen(true);
          if (value) onClear();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') { setOpen(false); setQuery(value); }
          if (event.key === 'ArrowDown' && matches.length) {
            event.preventDefault();
            setOpen(true);
            setActiveIndex((index) => open ? Math.min(index + 1, matches.length - 1) : 0);
          }
          if (event.key === 'ArrowUp' && open && matches.length) {
            event.preventDefault();
            setActiveIndex((index) => Math.max(index - 1, 0));
          }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (open && matches[activeIndex]) choose(matches[activeIndex]);
          }
        }} />
      <button type="button" aria-label={`Xem danh sách ${label.toLowerCase()}`}
        className="checkout-division-toggle" disabled={disabled}
        onClick={() => { setSearching(false); setActiveIndex(0); setOpen((current) => !current); }}>⌄</button>
    </div>
    {open && <div id={`${id}-options`} role="listbox" aria-label={label}
      className="checkout-division-options">
      {matches.length ? matches.map((division, index) =>
        <button id={`${id}-option-${index}`} key={division.code} type="button" role="option"
          aria-selected={division.name === value}
          className={`checkout-division-option${index === activeIndex ? ' is-active' : ''}`}
          onMouseEnter={() => setActiveIndex(index)} onClick={() => choose(division)}>
          {division.name}
        </button>) : <p className="checkout-division-empty">Không tìm thấy. Hãy thử tên khác.</p>}
    </div>}
  </div>;
}

function emptyCart(ownerType: 'user' | 'guest', ownerId: string): CartSnapshot {
  return {
    ownerType, ownerId, redisKey: `cart:${ownerType}:${ownerId}`, ttlSeconds: 0, items: [],
    itemCount: 0, subtotalVnd: 0, shippingFeeVnd: 0, totalVnd: 0,
  };
}

export function formatShippingEstimate(estimatedDeliveryDate: string, now = new Date()): string {
  const [year, month, day] = estimatedDeliveryDate.split('-').map(Number);
  const latestDay = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.max(0, Math.round((latestDay - today) / 86_400_000));
  return `${days} ngày · chậm nhất ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
}

function readReviewPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Không thể đọc ảnh đã chọn.'));
    reader.readAsDataURL(file);
  });
}

export function CheckoutReview({ preview, address }: { preview: OrderPreview; address: string }) {
  return <section aria-label="Rà soát đơn hàng" className="surface" style={{ padding: '16px' }}>
    <h3>Rà soát đơn hàng trước khi đặt</h3>
    <p>Giao tới: {address}</p>
    <ul>{preview.items.map((item) => <li key={`${item.productSlug}-${item.variantSku}`}>
      {item.productName} × {item.quantity} · SKU {item.variantSku}{item.dyeLot && ` · Lô nhuộm ${item.dyeLot}`}
      {item.customOptions && ` · Cá nhân hóa: ${Object.values(item.customOptions).filter(Boolean).join(', ')}`}
      {' · '}{formatVnd(item.lineTotalVnd)}
    </li>)}</ul>
    {preview.items.some((item) => item.customOptions && Object.values(item.customOptions).some(Boolean)) &&
      <p>Hàng cá nhân hóa cần thanh toán VNPAY và không thể hủy khi thợ đã bắt đầu làm.</p>}
    {hasMixedDyeLots(preview.items) &&
      <p role="alert">Giỏ có len cùng màu từ nhiều lô nhuộm. Màu sắc có thể chênh lệch giữa các lô.</p>}
    <p>Tạm tính: {formatVnd(preview.subtotalVnd)}</p>
    <p>Voucher {preview.voucherCode ?? 'không có'}: -{formatVnd(preview.discountVnd)}</p>
    <p>Giao hàng {preview.shipping.serviceName} · dự kiến {formatShippingEstimate(preview.shipping.estimatedDeliveryDate)}: {formatVnd(preview.shippingFeeVnd)}</p>
    <p><strong>Tổng thanh toán cuối cùng: {formatVnd(preview.totalVnd)}</strong></p>
  </section>;
}

function hasMixedDyeLots(items: Array<{ productSlug: string; variantLabel: string; dyeLot?: string }>) {
  const groups = new Map<string, Set<string>>();
  for (const item of items) {
    if (!item.dyeLot) continue;
    const key = `${item.productSlug}:${item.variantLabel}`;
    const lots = groups.get(key) ?? new Set<string>();
    lots.add(item.dyeLot);
    groups.set(key, lots);
  }
  return [...groups.values()].some((lots) => lots.size > 1);
}

export function OrderSuccess({ order, cartCleanupFailed }: { order: OrderDetail; cartCleanupFailed: boolean }) {
    const address = order.shippingAddress;
    const isCod = order.paymentMethod === 'COD';
    return <main className="container order-success-page">
      <section className="order-success-hero" role="status">
        <span className="order-success-mark" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
            strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4.5 4.5L19 7" /></svg>
        </span>
        <span className="order-success-kicker">{isCod ? 'Đặt hàng thành công' : 'Đơn hàng đã được tạo'}</span>
        <h1>{isCod ? 'Cảm ơn bạn đã đặt hàng!' : 'Hoàn tất thanh toán để xác nhận đơn'}</h1>
        <p>{isCod
          ? 'Mây & Len đã nhận đơn hàng và sẽ chuẩn bị sản phẩm cho bạn.'
          : 'Bạn có thể theo dõi trạng thái thanh toán và tiến độ xử lý đơn hàng.'}</p>
        <div className="order-success-code"><span>Mã đơn hàng</span><strong>{order.orderCode}</strong></div>
        <div className="order-success-actions">
          <a className="btn btn-primary" href={`/orders/track?code=${encodeURIComponent(order.orderCode)}`}>
            Theo dõi đơn hàng <span aria-hidden="true">→</span></a>
          <a className="btn btn-outline" href="/products">Tiếp tục mua sắm</a>
        </div>
      </section>
      <div className="order-success-grid">
        <section className="surface order-success-panel" aria-label="Thông tin nhận hàng">
          <h2>Thông tin nhận hàng</h2>
          <dl>
            <div><dt>Người nhận</dt><dd>{address.recipientName} · {address.phone}</dd></div>
            <div><dt>Địa chỉ giao hàng</dt><dd>{[address.street, address.ward, address.district, address.city]
              .filter(Boolean).join(', ')}</dd></div>
            <div><dt>Thanh toán</dt><dd>{isCod ? 'Thanh toán khi nhận hàng (COD)' : 'VNPAY QR'}</dd></div>
            {order.shipping && <div><dt>Giao hàng</dt><dd>{order.shipping.serviceName} · dự kiến{' '}
              {formatShippingEstimate(order.shipping.estimatedDeliveryDate)}</dd></div>}
          </dl>
        </section>
        <section className="surface order-success-panel" aria-label="Tóm tắt đơn hàng">
          <h2>Tóm tắt đơn hàng</h2>
          <div className="order-success-items">
            {order.items.map((item, index) => <div key={`${item.variantSku}-${index}`}>
              <span>{item.productName}<small>{item.variantLabel} · Số lượng {item.quantity}</small></span>
              <strong>{formatVnd(item.lineTotalVnd)}</strong>
            </div>)}
          </div>
          <div className="order-success-totals">
            <div><span>Tạm tính</span><strong>{formatVnd(order.subtotalVnd)}</strong></div>
            {Boolean(order.discountVnd) && <div><span>Giảm giá</span>
              <strong>−{formatVnd(order.discountVnd ?? 0)}</strong></div>}
            <div><span>Phí giao hàng</span><strong>{formatVnd(order.shippingFeeVnd)}</strong></div>
            <div className="order-success-total"><span>Tổng thanh toán</span>
              <strong>{formatVnd(order.totalVnd)}</strong></div>
          </div>
        </section>
      </div>
      {cartCleanupFailed && <p className="order-success-warning" role="alert">
        Đơn hàng đã được ghi nhận. Vui lòng kiểm tra giỏ hàng trước khi mua tiếp vì một số sản phẩm có thể vẫn còn trong giỏ.
      </p>}
    </main>;
  }

export interface CustomerCommerceHubProps {
  checkoutSelectionOnly?: boolean;
  initialSession?: AuthSession | null;
  initialCart?: CartSnapshot | null;
  initialOrders?: OrderDetail[];
  initialActivity?: ActivityEvent[];
  initialRecommendations?: RecommendationResponse | null;
  onPlaceOrder?: (payload: {
    recipientName: string;
    phone: string;
    street: string;
    district: string;
    ward: string;
    city: string;
  }) => Promise<OrderDetail> | OrderDetail;
  onCancelOrder?: (orderCode: string) => Promise<void> | void;
}

export function CustomerCommerceHub({
  checkoutSelectionOnly = false,
  initialSession = null,
  initialCart = null,
  initialOrders = [],
  initialActivity = [],
  initialRecommendations = null,
  onPlaceOrder,
  onCancelOrder,
}: CustomerCommerceHubProps) {
  const [session, setSession] = useState<AuthSession | null>(initialSession);
  const [guestSessionId, setGuestSessionId] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [guestOtp, setGuestOtp] = useState('');
  const [guestChallengeId, setGuestChallengeId] = useState('');
  const [guestCheckoutToken, setGuestCheckoutToken] = useState('');
  const [guestVerifiedEmail, setGuestVerifiedEmail] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [cart, setCart] = useState<CartSnapshot>(
    initialCart ?? emptyCart('guest', ''),
  );
  const [cartLoaded, setCartLoaded] = useState(Boolean(initialCart || onPlaceOrder));
  const [checkoutKeys, setCheckoutKeys] = useState<string[]>([]);
  const [placedOrder, setPlacedOrder] = useState<OrderDetail | null>(null);
  const [cartCleanupFailed, setCartCleanupFailed] = useState(false);
  const [orders, setOrders] = useState<OrderDetail[]>(initialOrders);

  async function refreshOrders() {
    if (!session) return;
    try {
      const response = await memberFetch(`${DEFAULT_API_BASE}/orders`, { cache: 'no-store',
        headers: { Authorization: `Bearer ${session.accessToken}` } });
      if (!response.ok) throw new Error('Không tải được trạng thái đơn hàng mới nhất.');
      setOrders(((await response.json()) as { items: OrderDetail[] }).items);
    } catch (error) { setStatusMessage((error as Error).message); }
  }
  const [activityLogs, setActivityLogs] = useState<ActivityEvent[]>(initialActivity);
  const [recommendations, setRecommendations] = useState<RecommendationResponse | null>(
    initialRecommendations,
  );

  useEffect(() => {
    if (onPlaceOrder || onCancelOrder) return;
    setCheckoutKeys(getCheckoutSelection());
    void ensureGuestCartSession().then(setGuestSessionId).catch(() => setGuestSessionId(getGuestSessionId()));
    setSession(getMemberSession());
  }, [onPlaceOrder, onCancelOrder]);

  useEffect(() => {
    if (!guestSessionId || onPlaceOrder || onCancelOrder) return;
    let active = true;
    const owner = session ? `user/${encodeURIComponent(session.user.id)}` : `guest/${guestSessionId}`;
    const headers = session ? { Authorization: `Bearer ${session.accessToken}` } : undefined;

    async function hydrateLiveNoSqlState() {
      try {
        const [cartRes, ordersRes, recRes, actRes] = await Promise.all([
          memberFetch(`${DEFAULT_API_BASE}/carts/${owner}`, { cache: 'no-store', headers,
            ...(session ? {} : { credentials: 'include' }) }),
          session ? memberFetch(`${DEFAULT_API_BASE}/orders`, { cache: 'no-store', headers }) : null,
          fetch(`${DEFAULT_API_BASE}/recommendations/len-milk-cotton-125g?limit=4`, {
            cache: 'no-store',
          }),
          fetch(`${DEFAULT_API_BASE}/activity?actorId=${guestSessionId}&limit=10`, {
            cache: 'no-store',
          }),
        ]);
        if (!active) return;
        if (cartRes.ok) {
          const liveCart = (await cartRes.json()) as CartSnapshot;
          if (active) setCart(liveCart);
        }
        if (ordersRes?.ok) {
          const liveOrders = (await ordersRes.json()) as { items: OrderDetail[] };
          setOrders(liveOrders.items);
        }
        if (recRes.ok) {
          setRecommendations((await recRes.json()) as RecommendationResponse);
        }
        if (actRes.ok) {
          const liveAct = (await actRes.json()) as { items: ActivityEvent[] };
          setActivityLogs(liveAct.items);
        }
      } catch {
        // Keep default state gracefully if API is offline
      } finally {
        if (active) setCartLoaded(true);
      }
    }

    void hydrateLiveNoSqlState();
    return () => {
      active = false;
    };
  }, [guestSessionId, session, onPlaceOrder, onCancelOrder]);

  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [recipientName, setRecipientName] = useState(initialSession?.user.fullName ?? '');
  const [phone, setPhone] = useState(initialSession?.user.phone ?? '');
  const [street, setStreet] = useState('');
  const [district, setDistrict] = useState('');
  const [ward, setWard] = useState('');
  const [city, setCity] = useState('');
  const [provinces, setProvinces] = useState<Division[]>([]);
  const [wards, setWards] = useState<Division[]>([]);
  const [provincesLoading, setProvincesLoading] = useState(!onPlaceOrder);
  const [wardsLoading, setWardsLoading] = useState(false);
  const [provincesError, setProvincesError] = useState(false);
  const [wardsError, setWardsError] = useState(false);
  const selectedProvince = provinces.find((province) =>
    normalizeDivisionName(province.name) === normalizeDivisionName(city));
  const selectedWard = wards.find((entry) => normalizeDivisionName(entry.name) === normalizeDivisionName(ward));
  const selectedProvinceCode = selectedProvince?.code;
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'VNPAY_QR'>('COD');
  const [carrierCode, setCarrierCode] = useState<'STANDARD' | 'EXPRESS'>('STANDARD');
  const [acceptedMixedLotsFingerprint, setAcceptedMixedLotsFingerprint] = useState('');
  const [shippingQuotes, setShippingQuotes] = useState<ShippingQuote[]>([]);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [returnOrderCode, setReturnOrderCode] = useState<string | null>(null);
  const [returnKind, setReturnKind] = useState<'CANCEL_REQUEST' | 'RETURN_EXCHANGE' | 'REFUND_ONLY'>('RETURN_EXCHANGE');
  const [returnReason, setReturnReason] = useState<'SHOP_ERROR' | 'DAMAGED_IN_TRANSIT' | 'WRONG_ITEM' | 'OTHER'>('SHOP_ERROR');
  const [returnDetail, setReturnDetail] = useState('');
  const [returnPhotos, setReturnPhotos] = useState('');
  const [vnpayAvailable, setVnpayAvailable] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reviewOrderCode, setReviewOrderCode] = useState<string | null>(null);
  const [savingReview, setSavingReview] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [vouchers, setVouchers] = useState<string[]>([]);
  const [shopVouchers, setShopVouchers] = useState<VoucherDto[]>([]);
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherMenuOpen, setVoucherMenuOpen] = useState(false);
  const [voucherSearchActive, setVoucherSearchActive] = useState(false);
  const [voucherActiveIndex, setVoucherActiveIndex] = useState(0);
  const checkoutAttempt = useRef<{ payload: string; key: string } | null>(null);
  const checkoutItems = useMemo(() => checkoutSelectionOnly && !onPlaceOrder
    ? cart.items.filter((item) => checkoutKeys.includes(cartLineKey(item))) : cart.items,
  [cart.items, checkoutKeys, checkoutSelectionOnly, onPlaceOrder]);
  const checkoutSubtotal = checkoutItems.reduce((sum, item) => sum + item.lineTotalVnd, 0);
  const availableShopVouchers = shopVouchers.filter((voucher) => {
    const now = Date.now();
    return voucher.active && (!voucher.startsAt || Date.parse(voucher.startsAt) <= now) &&
      (!voucher.expiresAt || Date.parse(voucher.expiresAt) > now) &&
      (!voucher.usageLimit || voucher.usedCount < voucher.usageLimit);
  });
  const reviewVouchers = vouchers.filter((code) => !availableShopVouchers.some((voucher) => voucher.code === code));
  const selectedShippingQuote = shippingQuotes.find((quote) => quote.carrierCode === carrierCode);
  const deliveryQuote = preview?.shipping ?? selectedShippingQuote;
  const voucherOptions = [
    ...availableShopVouchers.map((voucher) => ({
      code: voucher.code,
      eligible: checkoutSubtotal >= voucher.minOrderVnd,
      label: `${voucher.discountType === 'percent'
        ? `Giảm ${voucher.discountValue}%` : `Giảm ${formatVnd(voucher.discountValue)}`}${voucher.minOrderVnd > 0
        ? ` · Đơn từ ${formatVnd(voucher.minOrderVnd)}` : ''}${checkoutSubtotal < voucher.minOrderVnd
        ? ` · Cần thêm ${formatVnd(voucher.minOrderVnd - checkoutSubtotal)}` : ''}`,
    })),
    ...reviewVouchers.map((code) => ({ code, eligible: true, label: 'Voucher đánh giá giảm 10%' })),
  ];
  const shownVoucherOptions = voucherSearchActive
    ? voucherOptions.filter((option) => option.code.includes(voucherCode)) : voucherOptions;
  const hasCustomization = checkoutItems.some((item) => item.customOptions &&
    Object.values(item.customOptions).some((value) => typeof value === 'string' && value.trim().length > 0));
  const mixedLotsFingerprint = JSON.stringify((preview?.items ?? []).map((item) =>
    [item.productSlug, item.variantSku, item.dyeLot, item.quantity]));
  const acceptMixedDyeLots = acceptedMixedLotsFingerprint !== '' && acceptedMixedLotsFingerprint === mixedLotsFingerprint;

  useEffect(() => {
    if (onPlaceOrder) return;
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 8000);
    void fetch(`${DIVISIONS_API_BASE}/new-provinces?limit=100`, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được tỉnh/thành phố.');
        return response.json() as Promise<unknown>;
      })
      .then((data) => {
        const rows = parseDivisions(data);
        if (!rows.length) throw new Error('Danh sách tỉnh/thành phố trống.');
        setProvinces(rows);
        setProvincesError(false);
      })
      .catch(() => { if (active) setProvincesError(true); })
      .finally(() => { clearTimeout(timeout); if (active) setProvincesLoading(false); });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [onPlaceOrder]);

  useEffect(() => {
    if (!selectedProvinceCode) { setWards([]); setWardsError(false); return; }
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 8000);
    setWardsLoading(true);
    setWards([]);
    setWardsError(false);
    void fetch(`${DIVISIONS_API_BASE}/new-provinces/${encodeURIComponent(selectedProvinceCode)}/wards?limit=500`,
      { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được phường/xã.');
        return response.json() as Promise<unknown>;
      })
      .then((data) => {
        const rows = parseDivisions(data);
        if (!rows.length) throw new Error('Danh sách phường/xã trống.');
        setWards(rows);
      })
      .catch(() => { if (active) setWardsError(true); })
      .finally(() => { clearTimeout(timeout); if (active) setWardsLoading(false); });
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [selectedProvinceCode]);

  useEffect(() => {
    if (hasCustomization && vnpayAvailable) setPaymentMethod('VNPAY_QR');
  }, [hasCustomization, vnpayAvailable]);

  useEffect(() => {
    if (onPlaceOrder || !city.trim() || !(district.trim() || ward.trim()) || !checkoutItems.length) {
      setShippingQuotes([]);
      return;
    }
    setShippingQuotes([]);
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${DEFAULT_API_BASE}/shipping/quote`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ city, ...(district.trim() ? { district } : { ward }), subtotalVnd: checkoutSubtotal,
            items: checkoutItems.map(({ productSlug, variantSku, quantity, customOptions }) =>
              ({ productSlug, variantSku, quantity, customOptions })) }),
        });
        if (response.ok) setShippingQuotes(((await response.json()) as { quotes: ShippingQuote[] }).quotes);
      } catch { /* Retain the last quote while the network is unavailable. */ }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [city, district, ward, checkoutItems, checkoutSubtotal, onPlaceOrder]);

  useEffect(() => {
    if (onPlaceOrder || (!session && !guestSessionId) || !city.trim() || !ward.trim() || !checkoutItems.length ||
      (!session && hasCustomization)) {
      setPreview(null); return;
    }
    const controller = new AbortController();
    setPreview(null);
    setPreviewError('');
    const timer = setTimeout(async () => {
      try {
        const response = await memberFetch(`${DEFAULT_API_BASE}/orders/${session ? 'preview' : 'guest/preview'}`, {
          method: 'POST', signal: controller.signal,
          ...(!session ? { credentials: 'include' as const } : {}),
          headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}) },
          body: JSON.stringify({ paymentMethod, carrierCode, voucherCode: voucherCode || undefined,
            ...(!session ? { guestSessionId } : {}),
            shippingAddress: { recipientName, phone, street, ...(district.trim() ? { district } : {}), ward, city },
            items: checkoutItems.map(({ productSlug, variantSku, quantity, customOptions }) =>
              ({ productSlug, variantSku, quantity, customOptions })) }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message ?? 'Không lấy được báo giá cuối cùng');
        setPreview(result as OrderPreview);
      } catch (error) {
        if (!controller.signal.aborted) setPreviewError((error as Error).message);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [session, guestSessionId, hasCustomization, checkoutItems, city, district, ward, street, recipientName, phone, paymentMethod, carrierCode, voucherCode, onPlaceOrder]);

  async function requestGuestEmail() {
    if (!guestSessionId || !guestEmail.trim()) return;
    try {
      const response = await fetch(`${DEFAULT_API_BASE}/orders/guest/email/request`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guestSessionId, email: guestEmail.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Chưa gửi được mã xác thực.');
      setGuestChallengeId(result.challengeId);
      setGuestOtp('');
      setStatusMessage('Đã gửi mã 6 số tới email. Mã có hiệu lực 10 phút.');
    } catch (error) { setStatusMessage((error as Error).message); }
  }

  async function verifyGuestEmail() {
    try {
      const response = await fetch(`${DEFAULT_API_BASE}/orders/guest/email/verify`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guestSessionId, email: guestEmail.trim(), challengeId: guestChallengeId, otp: guestOtp }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Mã xác thực không đúng.');
      setGuestCheckoutToken(result.token);
      setGuestVerifiedEmail(result.email);
      setGuestOtp('');
      setStatusMessage(`Đã xác thực ${result.email}. Bạn có thể đặt hàng.`);
    } catch (error) { setStatusMessage((error as Error).message); }
  }

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void memberFetch(`${DEFAULT_API_BASE}/auth/addresses`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { items: SavedAddress[] } | null) => { if (data) setAddresses(data.items); })
      .catch(() => undefined);
    void memberFetch(`${DEFAULT_API_BASE}/reviews/vouchers`, {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      signal: controller.signal,
    })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { items: string[] } | null) => { if (data) setVouchers(data.items); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    void fetch(`${DEFAULT_API_BASE}/vouchers?activeOnly=true`, { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { items?: VoucherDto[] } | null) => {
        if (data && Array.isArray(data.items)) setShopVouchers(data.items);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [session]);

  function selectAddress(id: string) {
    setSelectedAddressId(id);
    const address = addresses.find((entry) => entry.id === id);
    if (!address) return;
    setRecipientName(address.recipientName);
    setPhone(address.phone);
    setStreet(address.street);
    setDistrict(address.district ?? '');
    setWard(address.ward ?? '');
    setCity(address.city);
  }

  async function removeSelectedAddress() {
    if (!session || !selectedAddressId) return;
    try {
      const response = await memberFetch(`${DEFAULT_API_BASE}/auth/addresses/${encodeURIComponent(selectedAddressId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.accessToken}` },
      });
      if (!response.ok) throw new Error('Không xóa được địa chỉ.');
      setAddresses((current) => current.filter(({ id }) => id !== selectedAddressId));
      setSelectedAddressId('');
      setStatusMessage('Đã xóa địa chỉ đã lưu.');
    } catch (error) {
      setStatusMessage((error as Error).message);
    }
  }

  useEffect(() => {
    if (onPlaceOrder) return;
    const controller = new AbortController();
    void fetch(`${DEFAULT_API_BASE}/orders/payment-methods`, { signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => setVnpayAvailable(data?.vnpaySandbox === true))
      .catch(() => undefined);
    return () => controller.abort();
  }, [onPlaceOrder]);

  async function submitReview(event: React.FormEvent<HTMLFormElement>, order: OrderDetail) {
    event.preventDefault();
    if (!session || savingReview) return;
    const form = new FormData(event.currentTarget);
    const files = form.getAll('photos').filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length > 3 || files.some((file) => file.size > MAX_REVIEW_PHOTO_BYTES ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type))) {
      setStatusMessage('Chọn tối đa 3 ảnh JPG, PNG hoặc WebP, mỗi ảnh tối đa 256 KB.');
      return;
    }
    setSavingReview(true);
    try {
      const productSlug = form.get('productSlug');
      const response = await memberFetch(`${DEFAULT_API_BASE}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({
          orderCode: order.orderCode, productSlug, authorName: session.user.fullName,
          rating: Number(form.get('rating')), title: form.get('title'), comment: form.get('comment'),
          variantLabel: order.items.find((item) => item.productSlug === productSlug)?.variantLabel,
          photos: await Promise.all(files.map(readReviewPhoto)),
        }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message ?? 'Không thể gửi đánh giá.');
      }
      const saved = (await response.json()) as { voucherCode?: string };
      setReviewOrderCode(null);
      if (saved.voucherCode) setVouchers((current) => [saved.voucherCode!, ...current]);
      setStatusMessage(saved.voucherCode ? `Đã gửi đánh giá. Bạn nhận được voucher giảm 10% ${saved.voucherCode}.` : 'Đã gửi đánh giá.');
    } catch (error) {
      setStatusMessage((error as Error).message);
    } finally {
      setSavingReview(false);
    }
  }

  async function handleCheckoutSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (placingOrder) return;
    if (!recipientName.trim() || !phone.trim() || !street.trim() || !ward.trim()) {
      setStatusMessage('Vui lòng điền đầy đủ thông tin nhận hàng');
      return;
    }

    if (onPlaceOrder) {
      const created = await onPlaceOrder({
        recipientName,
        phone,
        street,
        district,
        ward,
        city,
      });
      setOrders((prev) => [created, ...prev]);
      setStatusMessage(`Đặt hàng COD thành công: ${created.orderCode}`);
      return;
    }

    setPlacingOrder(true);
    try {
      if (!session && (!guestCheckoutToken || guestVerifiedEmail !== guestEmail.trim().toLowerCase())) {
        throw new Error('Vui lòng xác thực email trước khi đặt hàng.');
      }
      if (!acceptedTerms && !onPlaceOrder) throw new Error('Vui lòng đọc và đồng ý điều kiện giao dịch.');
      if (!checkoutItems.length) throw new Error('Chưa chọn sản phẩm để thanh toán.');
      if (!preview) throw new Error('Vui lòng chờ báo giá cuối cùng trước khi đặt hàng.');
      if (hasMixedDyeLots(preview.items) && !acceptMixedDyeLots) throw new Error('Vui lòng xác nhận phối nhiều lô nhuộm.');
      if (hasCustomization && paymentMethod === 'COD') throw new Error('Đơn cá nhân hóa cần thanh toán trước qua VNPAY.');
      if (hasCustomization && !vnpayAvailable) throw new Error('VNPAY chưa sẵn sàng cho đơn cá nhân hóa.');
      if (!session && (hasCustomization || voucherCode || paymentMethod !== 'COD')) {
        throw new Error('Khách vãng lai chỉ mua hàng có sẵn bằng COD.');
      }
      const payload = CreateOrderInputSchema.safeParse({
        ...(session ? { userId: session.user.id } : {}),
        guestSessionId,
        customerEmail: session?.user.email ?? guestVerifiedEmail,
        paymentMethod,
        carrierCode,
        acceptMixedDyeLots,
        ...(voucherCode ? { voucherCode } : {}),
        shippingAddress: { recipientName, phone, street, ...(district.trim() ? { district } : {}), ward, city },
        items: checkoutItems.map((item) => ({
          productSlug: item.productSlug,
          variantSku: item.variantSku,
          quantity: item.quantity,
          ...(item.customOptions ? { customOptions: item.customOptions } : {}),
        })),
      });
      if (!payload.success) throw new Error(payload.error.issues[0]?.message ?? 'Thông tin đơn hàng không hợp lệ');
      const payloadJson = JSON.stringify(payload.data);
      if (checkoutAttempt.current?.payload !== payloadJson) checkoutAttempt.current = {
        payload: payloadJson, key: window.crypto.randomUUID(),
      };
      const res = await memberFetch(`${DEFAULT_API_BASE}/orders${session ? '' : '/guest/checkout'}`, {
        method: 'POST',
        ...(!session ? { credentials: 'include' as const } : {}),
        headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.accessToken}` } :
          { 'x-guest-checkout-token': guestCheckoutToken }), 'Idempotency-Key': checkoutAttempt.current.key },
        body: payloadJson,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? 'Đặt hàng thất bại');
      }
      const created = (await res.json()) as OrderDetail;
      checkoutAttempt.current = null;
      setOrders((prev) => [created, ...prev]);
      let cleanupFailed = false;
      if (checkoutSelectionOnly) {
        const owner = session ? `user/${encodeURIComponent(session.user.id)}` : `guest/${guestSessionId}`;
        try {
          const response = await memberFetch(`${DEFAULT_API_BASE}/carts/${owner}`, {
            cache: 'no-store', ...(!session ? { credentials: 'include' as const } : {}),
          });
          if (!response.ok) throw new Error('Không thể kiểm tra giỏ hàng');
          const updatedCart = await response.json() as CartSnapshot;
          setCart(updatedCart);
          cleanupFailed = checkoutItems.some((purchased) => updatedCart.items.some((remaining) =>
            cartLineKey(remaining) === cartLineKey(purchased)));
        } catch {
          cleanupFailed = true;
        }
        clearCheckoutSelection();
      } else {
        setCart(emptyCart(session ? 'user' : 'guest', session?.user.id ?? guestSessionId));
      }
      setPlacedOrder(created);
      setCartCleanupFailed(cleanupFailed);
      setAcceptedTerms(false);
      setVouchers((current) => current.filter((code) => code !== voucherCode));
      setVoucherCode('');
      if (created.paymentUrl) window.location.assign(created.paymentUrl);
    } catch (error) {
      setStatusMessage((error as Error).message);
    } finally {
      setPlacingOrder(false);
    }
  }

  async function submitReturnRequest(event: React.FormEvent) {
    event.preventDefault();
    if (!session || !returnOrderCode) return;
    try {
      const response = await memberFetch(`${DEFAULT_API_BASE}/returns`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({ orderCode: returnOrderCode, kind: returnKind, reason: returnReason,
          detail: returnDetail, photoUrls: returnPhotos.split(/\s+/).filter(Boolean) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Không thể gửi yêu cầu');
      setStatusMessage(`Đã gửi yêu cầu ${returnKind} cho đơn ${returnOrderCode}`);
      setReturnOrderCode(null); setReturnDetail(''); setReturnPhotos('');
    } catch (error) { setStatusMessage((error as Error).message); }
  }

  async function handleCancelOrder(orderCode: string) {
    try {
      if (onCancelOrder) {
        await onCancelOrder(orderCode);
      } else {
        if (!session) throw new Error('Vui lòng đăng nhập để hủy đơn.');
        const response = await memberFetch(`${DEFAULT_API_BASE}/orders/${encodeURIComponent(orderCode)}/cancel`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.accessToken}` },
        });
        if (!response.ok) throw new Error('Không thể hủy đơn hàng.');
        const cancelled = (await response.json()) as OrderDetail;
        if (cancelled.voucherCode) setVouchers((current) => Array.from(new Set([cancelled.voucherCode!, ...current])));
        setOrders((current) => current.map((order) => order.orderCode === orderCode ? cancelled : order));
        setStatusMessage(`Đã hủy đơn hàng ${orderCode} và hoàn tồn kho`);
        return;
      }
    } catch (error) {
      setStatusMessage((error as Error).message);
      return;
    }
    setOrders((prev) =>
      prev.map((order) =>
        order.orderCode === orderCode
          ? { ...order, status: 'CANCELLED', inventoryRestored: true }
          : order,
      ),
    );
    setStatusMessage(`Đã hủy đơn hàng ${orderCode} và hoàn tồn kho`);
  }

  if (checkoutSelectionOnly && !onPlaceOrder && !cartLoaded) {
    return <div className="container section"><p role="status">Đang tải sản phẩm thanh toán…</p></div>;
  }
  if (checkoutSelectionOnly && placedOrder) return <OrderSuccess order={placedOrder} cartCleanupFailed={cartCleanupFailed} />;
  if (checkoutSelectionOnly && !onPlaceOrder && !checkoutItems.length) {
    return <div className="container section"><div className="surface cart-empty">
      <h1>Chưa có sản phẩm để thanh toán</h1><p className="muted">Hãy chọn sản phẩm trong giỏ hàng rồi nhấn Mua hàng.</p>
      <a className="btn btn-primary" href="/cart">Về giỏ hàng</a>
    </div></div>;
  }

  return (
    <div className="container section checkout-page">
      <div className="section-head checkout-intro">
        <div>
          <a className="checkout-back" href="/cart">← Quay lại giỏ hàng</a>
          <span className="eyebrow">Bước cuối cùng</span>
          <h1>Thanh toán</h1>
          <p>Kiểm tra thông tin nhận hàng và tổng tiền trước khi đặt.</p>
        </div>
      </div>

      {statusMessage ? (
        <div
          role="status"
          className="surface checkout-status"
          style={{
            padding: '14px 18px',
            marginBottom: '24px',
            background: '#d9f4e9',
            color: '#1e654f',
            fontWeight: 700,
          }}
        >
          {statusMessage}
        </div>
      ) : null}

      <div className="checkout-columns">
      <div className="checkout-grid cart-overview">
        <section className="surface checkout-summary" aria-label="Sản phẩm thanh toán">
          <span className="eyebrow">Đơn hàng của bạn</span>
          <h2>{checkoutItems.length} sản phẩm đã chọn</h2>
          {checkoutItems.map((item) => <div className="checkout-line" key={cartLineKey(item)}>
            <div><strong>{item.productName}</strong><span>{item.variantLabel} · Số lượng {item.quantity}</span></div>
            <strong className="money">{formatVnd(item.lineTotalVnd)}</strong>
          </div>)}
          <div className="checkout-summary-prices">
            <div><span>Tạm tính</span><strong className="money">{formatVnd(preview?.subtotalVnd ?? checkoutSubtotal)}</strong></div>
            <div><span>Phí giao hàng</span><strong className="money">
              {preview ? formatVnd(preview.shippingFeeVnd) : selectedShippingQuote
                ? formatVnd(selectedShippingQuote.feeVnd) : 'Chờ địa chỉ'}
            </strong></div>
            {deliveryQuote && <p className="checkout-shipping-estimate">
              Dự kiến giao trong {formatShippingEstimate(deliveryQuote.estimatedDeliveryDate)}
            </p>}
            {preview && preview.discountVnd > 0 && <div className="checkout-summary-discount">
              <span>Giảm giá</span><strong className="money">−{formatVnd(preview.discountVnd)}</strong>
            </div>}
            <div className="checkout-summary-total"><span>Tổng thanh toán</span>
              <strong className="money">{preview ? formatVnd(preview.totalVnd) : '—'}</strong>
            </div>
          </div>
          <p className="checkout-summary-note">{preview
            ? 'Tổng tiền đã gồm phí giao hàng và ưu đãi hiện có.'
            : previewError || (selectedShippingQuote
              ? 'Phí giao hàng dự kiến đã hiển thị. Đang chờ xác nhận tổng tiền cuối cùng.'
              : 'Nhập địa chỉ giao hàng để xem tổng tiền cuối cùng.')}</p>
          {!onPlaceOrder && <label className="checkout-agreement"><input type="checkbox" checked={acceptedTerms}
            onChange={(event) => setAcceptedTerms(event.target.checked)} />
            <span>Tôi đã xem tổng tiền, <a href="/policies/shipping" target="_blank" rel="noreferrer">chính sách giao hàng</a> và{' '}
              <a href="/policies/returns" target="_blank" rel="noreferrer">đổi trả</a>.</span>
          </label>}
          <button type="submit" form="checkout-order-form" className="btn btn-primary checkout-place-order"
            disabled={placingOrder || (!onPlaceOrder && !preview) ||
              (hasCustomization && !vnpayAvailable) || (!session && !onPlaceOrder && !guestCheckoutToken)}>
            {placingOrder ? 'Đang đặt hàng…' : `Đặt hàng ${paymentMethod}`}
          </button>
        </section>

      </div>

      <div className="checkout-grid checkout-form-grid">
        <section className="surface checkout-details" aria-label="Thanh toán">
          <span className="eyebrow">Thông tin giao hàng</span>
          <h2>Địa chỉ nhận hàng</h2>
          <p className="checkout-section-lead">Điền thông tin để chúng mình giao món đồ thủ công đến đúng nơi.</p>
          <form id="checkout-order-form" onSubmit={handleCheckoutSubmit} className="checkout-form">
            {session && addresses.length > 0 && (
              <div className="checkout-field-full checkout-saved-address">
                <label className="field">Địa chỉ đã lưu
                  <select value={selectedAddressId} onChange={(event) => selectAddress(event.target.value)}>
                    <option value="">Nhập địa chỉ khác</option>
                    {addresses.map(({ id, label, city }) => <option key={id} value={id}>{label} · {city}</option>)}
                  </select>
                </label>
                {selectedAddressId && <button type="button" className="btn btn-outline"
                  onClick={removeSelectedAddress}>Xóa địa chỉ đã lưu</button>}
              </div>
            )}
            <label className="checkout-field-half">
              Người nhận
              <input
                aria-label="Người nhận"
                autoComplete="name"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
            </label>
            <label className="checkout-field-half">
              Số điện thoại
              <input
                aria-label="Số điện thoại"
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>
            <label className="checkout-field-full">
              Địa chỉ
              <input
                aria-label="Địa chỉ nhận hàng"
                autoComplete="street-address"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
              />
            </label>
            <div className="checkout-address-grid checkout-field-full">
              {provincesError || onPlaceOrder ? <label>Tỉnh / Thành phố
                <input aria-label="Tỉnh Thành phố" value={city}
                  onChange={(event) => { setCity(event.target.value); setDistrict(''); setWard(''); }} />
              </label> : <DivisionSearch id="checkout-province" label="Tỉnh / Thành phố" value={city}
                options={provinces} disabled={provincesLoading}
                placeholder={provincesLoading ? 'Đang tải tỉnh / thành phố…' : 'Nhập để tìm tỉnh / thành phố'}
                onSelect={(province) => {
                  setCity(province.name); setDistrict(''); setWard(''); setSelectedAddressId('');
                }} onClear={() => {
                  setCity(''); setDistrict(''); setWard(''); setSelectedAddressId('');
                }} />}
              {provincesError || wardsError || onPlaceOrder || Boolean(city && !selectedProvince) ?
                <label>Phường / Xã / Đặc khu
                  <input aria-label="Phường Xã" value={ward} onChange={(event) => {
                    setWard(event.target.value); setDistrict(''); setSelectedAddressId('');
                  }} />
                </label> : <DivisionSearch id="checkout-ward" label="Phường / Xã / Đặc khu" value={ward}
                  options={wards} disabled={!selectedProvince || wardsLoading}
                  placeholder={wardsLoading ? 'Đang tải phường / xã…' : 'Nhập để tìm phường / xã / đặc khu'}
                  onSelect={(selected) => {
                    setWard(selected.name); setDistrict(''); setSelectedAddressId('');
                  }} onClear={() => {
                    setWard(''); setDistrict(''); setSelectedAddressId('');
                  }} />}
            </div>
            {(provincesError || wardsError) && <p className="checkout-location-note checkout-field-full" role="status">
              Chưa tải được danh sách địa chỉ. Bạn có thể nhập tỉnh và phường/xã thủ công.
            </p>}
            <div className="checkout-form-divider checkout-field-full">
              <span className="eyebrow">Giao hàng &amp; thanh toán</span>
              <h3>Chọn cách nhận và trả tiền</h3>
            </div>
            <label className="checkout-field-full">
              Phương thức thanh toán
              <select
                aria-label="Phương thức thanh toán"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'COD' | 'VNPAY_QR')}
              >
                {!hasCustomization && <option value="COD">Thanh toán khi nhận hàng (COD)</option>}
                {vnpayAvailable && <option value="VNPAY_QR">Thanh toán VNPAY QR (Sandbox)</option>}
              </select>
            </label>
            {hasCustomization && <p className="muted checkout-field-full">Đơn cá nhân hóa yêu cầu thanh toán trước qua VNPAY.</p>}
            {shippingQuotes.length > 0 && <label className="field">Gói giao hàng
              <select aria-label="Gói giao hàng" value={carrierCode} onChange={(event) =>
                setCarrierCode(event.target.value as 'STANDARD' | 'EXPRESS')}>
                {shippingQuotes.map((quote) => <option key={quote.carrierCode} value={quote.carrierCode}>
                  {quote.serviceName} · {formatVnd(quote.feeVnd)} · dự kiến {formatShippingEstimate(quote.estimatedDeliveryDate)}
                </option>)}
              </select>
            </label>}
            {!session && !onPlaceOrder && <div className="checkout-guest-email checkout-field-full">
              <strong>Xác thực email để đặt hàng không cần tài khoản</strong>
              <label>Email nhận mã xác thực
                <input type="email" value={guestEmail} onChange={(event) => {
                  setGuestEmail(event.target.value); setGuestCheckoutToken(''); setGuestVerifiedEmail(''); setGuestChallengeId('');
                }} autoComplete="email" />
              </label>
              {!guestVerifiedEmail && <button type="button" className="btn btn-outline" disabled={!guestEmail.trim() || !checkoutItems.length}
                onClick={() => void requestGuestEmail()}>Gửi mã qua email</button>}
              {guestChallengeId && !guestVerifiedEmail && <><label>Mã 6 số
                <input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code"
                  value={guestOtp} onChange={(event) => setGuestOtp(event.target.value)} />
              </label><button type="button" className="btn btn-outline" disabled={!/^\d{6}$/.test(guestOtp)}
                onClick={() => void verifyGuestEmail()}>Xác thực email</button></>}
              {guestVerifiedEmail && <p role="status">Đã xác thực: <strong>{guestVerifiedEmail}</strong></p>}
            </div>}
            {session && <div className="checkout-voucher checkout-field-full"
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setVoucherMenuOpen(false);
              }}>
              <label htmlFor="checkout-voucher-code">Mã giảm giá</label>
              <div className="checkout-voucher-control">
                <input id="checkout-voucher-code" value={voucherCode} maxLength={40}
                  placeholder="Chọn hoặc nhập mã giảm giá" autoComplete="off"
                  role="combobox" aria-autocomplete="list" aria-expanded={voucherMenuOpen}
                  aria-controls="checkout-voucher-options"
                  aria-activedescendant={voucherMenuOpen && shownVoucherOptions[voucherActiveIndex]
                    ? `checkout-voucher-option-${voucherActiveIndex}` : undefined}
                  onFocus={() => { setVoucherSearchActive(false); setVoucherMenuOpen(voucherOptions.length > 0); }}
                  onChange={(event) => {
                    const nextCode = event.target.value.trim().toUpperCase();
                    setVoucherCode(nextCode);
                    setVoucherSearchActive(true);
                    setVoucherActiveIndex(0);
                    setVoucherMenuOpen(voucherOptions.some((option) => option.code.includes(nextCode)));
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setVoucherMenuOpen(false);
                    if (event.key === 'ArrowDown' && shownVoucherOptions.length > 0) {
                      event.preventDefault();
                      setVoucherMenuOpen(true);
                      setVoucherActiveIndex((index) => voucherMenuOpen
                        ? Math.min(index + 1, shownVoucherOptions.length - 1) : 0);
                    }
                    if (event.key === 'ArrowUp' && voucherMenuOpen) {
                      event.preventDefault();
                      setVoucherActiveIndex((index) => Math.max(index - 1, 0));
                    }
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      if (voucherMenuOpen && shownVoucherOptions[voucherActiveIndex]?.eligible) {
                        setVoucherCode(shownVoucherOptions[voucherActiveIndex].code);
                        setVoucherSearchActive(false);
                        setVoucherMenuOpen(false);
                      }
                    }
                  }} />
                {voucherOptions.length > 0 && <button type="button" className="checkout-voucher-toggle"
                  aria-label="Xem mã giảm giá có sẵn" aria-expanded={voucherMenuOpen}
                  onClick={() => {
                    setVoucherSearchActive(false);
                    setVoucherActiveIndex(0);
                    setVoucherMenuOpen((open) => !open);
                  }}>⌄</button>}
              </div>
              {voucherMenuOpen && shownVoucherOptions.length > 0 &&
                <div id="checkout-voucher-options" role="listbox" aria-label="Mã giảm giá có sẵn"
                  className="checkout-voucher-options">
                  {shownVoucherOptions.map((option, index) =>
                    <button id={`checkout-voucher-option-${index}`} type="button" role="option"
                      aria-selected={option.code === voucherCode} aria-disabled={!option.eligible}
                      disabled={!option.eligible} key={option.code}
                      className={`checkout-voucher-option${index === voucherActiveIndex ? ' is-active' : ''}`}
                      onMouseEnter={() => setVoucherActiveIndex(index)}
                      onClick={() => {
                        setVoucherCode(option.code);
                        setVoucherSearchActive(false);
                        setVoucherMenuOpen(false);
                      }}>
                      <strong>{option.code}</strong><span>{option.label}</span>
                    </button>)}
                </div>}
            </div>}
            <p className="muted checkout-field-full" style={{ margin: 0 }}>
              Tổng tiền và tình trạng còn hàng sẽ được cập nhật trước khi bạn đặt.
            </p>
            {!session && hasCustomization && <p role="status" className="muted checkout-field-full" style={{ margin: 0 }}>
              Sản phẩm cá nhân hóa cần đăng nhập và thanh toán trước.
            </p>}
            {previewError && <p role="alert" className="checkout-field-full">{previewError}</p>}
            {preview && <CheckoutReview preview={preview} address={`${recipientName}, ${phone} · ${[street, ward, district, city].filter(Boolean).join(', ')}`} />}
            {preview && hasMixedDyeLots(preview.items) && <label className="checkout-agreement checkout-field-full">
              <input type="checkbox" checked={acceptMixedDyeLots} onChange={(event) =>
                setAcceptedMixedLotsFingerprint(event.target.checked ? mixedLotsFingerprint : '')} />
              <span>Tôi đồng ý nhận len cùng màu từ nhiều lô nhuộm đã hiển thị ở trên.</span>
            </label>}
          </form>
        </section>

        {!checkoutSelectionOnly && <section className="surface" style={{ padding: '24px' }} aria-label="Đơn hàng của tôi">
          <span className="eyebrow">Theo dõi mua sắm</span>
          <h2>Đơn hàng của tôi ({orders.length})</h2>
          {session && <button type="button" className="btn btn-outline" onClick={() => void refreshOrders()}>
            Làm mới trạng thái đơn
          </button>}
          {orders.length === 0 ? (
            <p className="muted">Chưa có đơn hàng nào.</p>
          ) : (
            <div style={{ display: 'grid', gap: '12px' }}>
              {orders.map((order) => (
                <article
                  key={order.orderCode}
                  style={{
                    padding: '14px',
                    borderRadius: '14px',
                    border: '1px solid var(--line)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <strong>{order.orderCode}</strong>
                    <span>{orderStatusLabel(order.status)}</span>
                  </div>
                  <div className="muted" style={{ fontSize: '.84rem', margin: '6px 0' }}>
                    Tổng tiền: <strong className="money">{formatVnd(order.totalVnd)}</strong> •{' '}
                    <span>{order.paymentMethod}{order.paymentStatus ? ` · ${order.paymentStatus}` : ''}</span>
                  </div>
                  {order.trackingNumber && <p>Mã vận đơn <strong>{order.trackingNumber}</strong></p>}
                  <p><a href={`/orders/track?code=${encodeURIComponent(order.orderCode)}`}
                    aria-label={`Xem tiến độ đơn ${order.orderCode}`}>Xem tiến độ và giao hàng →</a></p>
                  {session && (['PENDING', 'CONFIRMED', 'DELIVERED', 'COMPLETED'].includes(order.status)) &&
                    <button type="button" className="btn btn-outline" onClick={() => {
                      setReturnOrderCode(order.orderCode);
                      setReturnKind(['PENDING', 'CONFIRMED'].includes(order.status) ? 'CANCEL_REQUEST' : 'RETURN_EXCHANGE');
                    }}>Yêu cầu hủy / đổi trả</button>}
                  {returnOrderCode === order.orderCode && ['DELIVERED', 'COMPLETED'].includes(order.status) &&
                    <ReturnRequestForm order={order} onSubmitted={async () => { await refreshOrders(); setReturnOrderCode(null); }} />}
                  {returnOrderCode === order.orderCode && ['PENDING', 'CONFIRMED'].includes(order.status) && <form onSubmit={submitReturnRequest} aria-label="Yêu cầu sau bán">
                    <label>Loại yêu cầu<select value={returnKind} onChange={(event) => setReturnKind(event.target.value as typeof returnKind)}>
                      {['PENDING', 'CONFIRMED'].includes(order.status) ? <option value="CANCEL_REQUEST">Hủy đơn</option> : <>
                        <option value="RETURN_EXCHANGE">Đổi/trả hàng</option><option value="REFUND_ONLY">Chỉ hoàn tiền</option></>}
                    </select></label>
                    <label>Lý do<select value={returnReason} onChange={(event) => setReturnReason(event.target.value as typeof returnReason)}>
                      <option value="SHOP_ERROR">Lỗi từ shop</option><option value="DAMAGED_IN_TRANSIT">Hư hại vận chuyển</option>
                      <option value="WRONG_ITEM">Sai sản phẩm</option><option value="OTHER">Lý do khác</option>
                    </select></label>
                    <label>Chi tiết<textarea value={returnDetail} minLength={10} maxLength={1000} required onChange={(event) => setReturnDetail(event.target.value)} /></label>
                    <label>Link ảnh HTTPS (tối đa 5, cách nhau bằng dấu cách)<textarea value={returnPhotos} onChange={(event) => setReturnPhotos(event.target.value)} /></label>
                    <button type="submit" className="btn btn-primary">Gửi yêu cầu</button>
                  </form>}
                  {order.craftingAssignedTo ? (
                    <div style={{ fontSize: '.8rem', color: '#1e654f', marginBottom: '6px' }}>
                      Thợ phụ trách: <strong>{order.craftingAssignedTo.artisanName}</strong>
                      {order.craftingAssignedTo.estimatedCompletionDate && (
                        <p>Dự kiến hoàn thành {order.craftingAssignedTo.estimatedCompletionDate}</p>
                      )}
                      {order.craftingAssignedTo.progressPhotoUrl &&
                        /^https?:\/\//i.test(order.craftingAssignedTo.progressPhotoUrl) && (
                        <img src={order.craftingAssignedTo.progressPhotoUrl} alt="Ảnh tiến độ chế tác" width={144} loading="lazy" />
                      )}
                    </div>
                  ) : null}
                  {order.statusHistory && order.statusHistory.length > 0 ? (
                    <ol
                      style={{
                        margin: '8px 0',
                        paddingLeft: '18px',
                        fontSize: '.78rem',
                        color: 'var(--muted)',
                      }}
                    >
                      {order.statusHistory.map((step, i) => (
                        <li key={`${order.orderCode}-step-${i}`}>
                          <strong>{orderStatusLabel(step.status)}</strong>{' '}
                          <time dateTime={step.timestamp}>
                            {new Date(step.timestamp).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                          </time>
                          {step.note ? ` — ${step.note}` : ''}
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  {order.status === 'PENDING' && (order.paymentMethod !== 'VNPAY_QR' || order.paymentStatus === 'FAILED') ? (
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => handleCancelOrder(order.orderCode)}
                    >
                      Hủy đơn {order.orderCode}
                    </button>
                  ) : null}
                  {session && order.status === 'COMPLETED' && order.items.length > 0 && (
                    <button type="button" className="btn btn-outline" onClick={() =>
                      setReviewOrderCode((current) => current === order.orderCode ? null : order.orderCode)}>
                      Viết đánh giá
                    </button>
                  )}
                  {reviewOrderCode === order.orderCode && (
                    <form onSubmit={(event) => void submitReview(event, order)}>
                      <label className="field">Sản phẩm
                        <select name="productSlug">{[...new Map(order.items.map((item) =>
                          [item.productSlug, item.productName])).entries()].map(([slug, name]) =>
                          <option value={slug} key={slug}>{name}</option>)}</select>
                      </label>
                      <label className="field">Số sao
                        <select name="rating" defaultValue="5">
                          {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating}</option>)}
                        </select>
                      </label>
                      <label className="field">Tiêu đề<input name="title" required minLength={2} maxLength={120} /></label>
                      <label className="field">Nhận xét<textarea name="comment" required minLength={5} maxLength={2000} /></label>
                      <label className="field">Ảnh đánh giá (tối đa 3, mỗi ảnh 256 KB)
                        <input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple />
                      </label>
                      <button type="submit" className="btn btn-primary" disabled={savingReview}>Gửi đánh giá</button>
                    </form>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>}
      </div>
      </div>

      {!checkoutSelectionOnly && recommendations ? (
        <section className="surface" style={{ padding: '24px', marginBottom: '24px' }}>
          <span className="eyebrow">Khám phá thêm</span>
          <h2>Có thể bạn sẽ thích</h2>
          <div className="product-grid" style={{ marginTop: '16px' }}>
            {recommendations.items.map((item) => (
              <div
                key={item.productSlug}
                style={{
                  padding: '16px',
                  borderRadius: '16px',
                  border: '1px solid var(--line)',
                }}
              >
                <strong>{item.productName}</strong>
                <p className="muted" style={{ fontSize: '.8rem', margin: '6px 0' }}>
                  Sản phẩm phù hợp với lựa chọn của bạn
                </p>
                <span className="money" style={{ fontWeight: 800 }}>
                  {formatVnd(item.priceVnd)}
                </span>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {!checkoutSelectionOnly && activityLogs.length > 0 ? (
        <section className="surface" style={{ padding: '24px' }}>
          <span className="eyebrow">Lịch sử xem hàng</span>
          <h2>Hoạt động gần đây</h2>
          <ul>
            {activityLogs.map((log) => (
              <li key={log.eventId}>
                <strong>{log.actionType}</strong> • {log.productSlug ?? log.searchQuery}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
