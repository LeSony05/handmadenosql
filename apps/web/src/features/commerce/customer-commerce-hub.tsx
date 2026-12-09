'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  CreateOrderInputSchema,
  formatVnd,
  orderStatusLabel,
  MAX_REVIEW_PHOTO_BYTES,
  type ActivityEvent,
  type AuthSession,
  type CartSnapshot,
  type CartItemSnapshot,
  type OrderDetail,
  type OrderPreview,
  type RecommendationResponse,
  type SavedAddress,
  type ShippingQuote,
} from '@handmade/shared-types';
import { clearMemberSession, getGuestSessionId, getMemberSession, memberFetch, saveMemberSession } from './storefront-session';

const DEFAULT_API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://127.0.0.1:4000/api/v1';

function emptyCart(ownerType: 'user' | 'guest', ownerId: string): CartSnapshot {
  return {
    ownerType, ownerId, redisKey: `cart:${ownerType}:${ownerId}`, ttlSeconds: 0, items: [],
    itemCount: 0, subtotalVnd: 0, shippingFeeVnd: 0, totalVnd: 0,
  };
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
    {preview.items.some((item) => item.quantity > 1 && item.dyeLot) &&
      <p>Với nhiều cuộn len cùng màu, vui lòng kiểm tra lô nhuộm trước khi đặt.</p>}
    <p>Tạm tính: {formatVnd(preview.subtotalVnd)}</p>
    <p>Voucher {preview.voucherCode ?? 'không có'}: -{formatVnd(preview.discountVnd)}</p>
    <p>Giao hàng {preview.shipping.serviceName} · dự kiến {preview.shipping.estimatedDeliveryDate}: {formatVnd(preview.shippingFeeVnd)}</p>
    <p><strong>Tổng thanh toán cuối cùng: {formatVnd(preview.totalVnd)}</strong></p>
  </section>;
}

export interface CustomerCommerceHubProps {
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
  const [cart, setCart] = useState<CartSnapshot>(
    initialCart ?? emptyCart('guest', ''),
  );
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
    setGuestSessionId(getGuestSessionId());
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
          memberFetch(`${DEFAULT_API_BASE}/carts/${owner}`, { cache: 'no-store', headers }),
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
      }
    }

    void hydrateLiveNoSqlState();
    return () => {
      active = false;
    };
  }, [guestSessionId, session, onPlaceOrder, onCancelOrder]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [registerName, setRegisterName] = useState('');
  const [registering, setRegistering] = useState(false);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [addressLabel, setAddressLabel] = useState('');
  const [recipientName, setRecipientName] = useState(initialSession?.user.fullName ?? '');
  const [phone, setPhone] = useState(initialSession?.user.phone ?? '');
  const [street, setStreet] = useState('');
  const [district, setDistrict] = useState('');
  const [ward, setWard] = useState('');
  const [city, setCity] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'COD' | 'VNPAY_QR'>('COD');
  const [carrierCode, setCarrierCode] = useState<'STANDARD' | 'EXPRESS'>('STANDARD');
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
  const [voucherCode, setVoucherCode] = useState('');
  const [changingCart, setChangingCart] = useState(false);
  const checkoutAttempt = useRef<{ payload: string; key: string } | null>(null);
  const hasCustomization = cart.items.some((item) => item.customOptions &&
    Object.values(item.customOptions).some((value) => typeof value === 'string' && value.trim().length > 0));

  useEffect(() => {
    if (hasCustomization && vnpayAvailable) setPaymentMethod('VNPAY_QR');
  }, [hasCustomization, vnpayAvailable]);

  useEffect(() => {
    if (onPlaceOrder || !city.trim() || !district.trim() || !cart.items.length) {
      setShippingQuotes([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${DEFAULT_API_BASE}/shipping/quote`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
          body: JSON.stringify({ city, district, subtotalVnd: cart.subtotalVnd,
            items: cart.items.map(({ productSlug, variantSku, quantity, customOptions }) =>
              ({ productSlug, variantSku, quantity, customOptions })) }),
        });
        if (response.ok) setShippingQuotes(((await response.json()) as { quotes: ShippingQuote[] }).quotes);
      } catch { /* Retain the last quote while the network is unavailable. */ }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [city, district, cart.items, cart.subtotalVnd, onPlaceOrder]);

  useEffect(() => {
    if (onPlaceOrder || !session || !city.trim() || !district.trim() || !ward.trim() || !cart.items.length) {
      setPreview(null); return;
    }
    const controller = new AbortController();
    setPreview(null);
    setPreviewError('');
    const timer = setTimeout(async () => {
      try {
        const response = await memberFetch(`${DEFAULT_API_BASE}/orders/preview`, {
          method: 'POST', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
          body: JSON.stringify({ paymentMethod, carrierCode, voucherCode: voucherCode || undefined,
            shippingAddress: { recipientName, phone, street, district, ward, city },
            items: cart.items.map(({ productSlug, variantSku, quantity, customOptions }) =>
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
  }, [session, cart.items, city, district, ward, street, recipientName, phone, paymentMethod, carrierCode, voucherCode, onPlaceOrder]);

  async function changeQuantity(item: CartItemSnapshot, quantity: number) {
    if (changingCart || !guestSessionId) return;
    setChangingCart(true);
    try {
      const owner = session ? `user/${encodeURIComponent(session.user.id)}` : `guest/${guestSessionId}`;
      const response = await memberFetch(`${DEFAULT_API_BASE}/carts/${owner}/items`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
        },
        body: JSON.stringify({
          productSlug: item.productSlug, variantSku: item.variantSku, quantity, customOptions: item.customOptions,
        }),
      });
      if (!response.ok) throw new Error('Không thể cập nhật giỏ hàng.');
      setCart(await response.json());
    } catch (error) {
      setStatusMessage((error as Error).message);
    } finally {
      setChangingCart(false);
    }
  }

  function logout() {
    clearMemberSession();
    setSession(null);
    setOrders([]);
    setCart(emptyCart('guest', guestSessionId));
    setAddresses([]);
    setSelectedAddressId('');
    setVouchers([]);
    setVoucherCode('');
    setRecipientName('');
    setPhone('');
    setStreet('');
    setDistrict('');
    setWard('');
    setCity('');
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

  function selectAddress(id: string) {
    setSelectedAddressId(id);
    const address = addresses.find((entry) => entry.id === id);
    if (!address) return;
    setRecipientName(address.recipientName);
    setPhone(address.phone);
    setStreet(address.street);
    setDistrict(address.district);
    setWard(address.ward ?? '');
    setCity(address.city);
  }

  async function saveAddress() {
    if (!session) return;
    try {
      const response = await memberFetch(`${DEFAULT_API_BASE}/auth/addresses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}` },
        body: JSON.stringify({ label: addressLabel, recipientName, phone, street, district, ward, city }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Không lưu được địa chỉ.');
      setAddresses((current) => [...current, data]);
      setSelectedAddressId(data.id);
      setAddressLabel('');
      setStatusMessage('Đã lưu địa chỉ.');
    } catch (error) {
      setStatusMessage((error as Error).message);
    }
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

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    try {
      const res = await fetch(`${DEFAULT_API_BASE}/auth/${registering ? 'register' : 'login'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, ...(registering ? { fullName: registerName } : {}) }),
      });
      if (!res.ok) {
        const details = await res.json().catch(() => ({}));
        throw new Error(details.message ?? (registering ? 'Đăng ký thất bại' : 'Đăng nhập thất bại'));
      }
      const data = (await res.json()) as AuthSession;
      if (data.user.role !== 'customer') throw new Error('Vui lòng đăng nhập bằng tài khoản khách hàng.');

      const mergeRes = await fetch(`${DEFAULT_API_BASE}/carts/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.accessToken}` },
        body: JSON.stringify({
          guestSessionId,
          userId: data.user.id,
        }),
      });
      if (mergeRes.ok) {
        setCart((await mergeRes.json()) as CartSnapshot);
      }
      saveMemberSession(data);
      setSession(data);
      setPassword('');
      setRecipientName(data.user.fullName);
      setPhone(data.user.phone ?? '');
      setStatusMessage(mergeRes.ok ? `Xin chào ${data.user.fullName}! Đã gộp giỏ hàng.` : 'Đã đăng nhập. Chưa thể gộp giỏ khách.');
    } catch (error) {
      setStatusMessage((error as Error).message);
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
      if (!session) throw new Error('Vui lòng đăng nhập trước khi đặt hàng.');
      if (!cart.items.length) throw new Error('Giỏ hàng đang trống.');
      if (!preview) throw new Error('Vui lòng chờ báo giá cuối cùng trước khi đặt hàng.');
      if (hasCustomization && paymentMethod === 'COD') throw new Error('Đơn cá nhân hóa cần thanh toán trước qua VNPAY.');
      if (hasCustomization && !vnpayAvailable) throw new Error('VNPAY chưa sẵn sàng cho đơn cá nhân hóa.');
      const payload = CreateOrderInputSchema.safeParse({
        userId: session.user.id,
        guestSessionId,
        customerEmail: session.user.email,
        paymentMethod,
        carrierCode,
        ...(voucherCode ? { voucherCode } : {}),
        shippingAddress: { recipientName, phone, street, district, ward, city },
        items: cart.items.map((item) => ({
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
      const res = await memberFetch(`${DEFAULT_API_BASE}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.accessToken}`,
          'Idempotency-Key': checkoutAttempt.current.key },
        body: payloadJson,
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        throw new Error(err.message ?? 'Đặt hàng thất bại');
      }
      const created = (await res.json()) as OrderDetail;
      checkoutAttempt.current = null;
      setOrders((prev) => [created, ...prev]);
      setCart(emptyCart('user', session.user.id));
      setVouchers((current) => current.filter((code) => code !== voucherCode));
      setVoucherCode('');
      setStatusMessage(`Đã tạo đơn ${created.orderCode} (${created.paymentMethod}), tổng thanh toán ${formatVnd(created.totalVnd)}.`);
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

  return (
    <div className="container section">
      <div className="section-head">
        <div>
          <span className="eyebrow">Mua sắm tại Mây &amp; Len</span>
          <h1>Giỏ hàng &amp; thanh toán</h1>
        </div>
      </div>

      {statusMessage ? (
        <div
          role="status"
          className="surface"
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

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '24px',
          marginBottom: '32px',
        }}
      >
        <section className="surface" style={{ padding: '24px' }} aria-label="Giỏ hàng">
          <span className="eyebrow">Sản phẩm đã chọn</span>
          <h2>Giỏ hàng của bạn</h2>
          {cart.items.length === 0 && <p>Giỏ hàng đang trống.</p>}
          {cart.items.map((item) => (
            <div
              key={JSON.stringify([item.productSlug, item.variantSku, item.customOptions])}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '12px 0',
                borderBottom: '1px solid var(--line)',
              }}
            >
              <div>
                <strong>{item.productName}</strong>
                <div className="muted" style={{ fontSize: '.82rem' }}>
                  {item.variantLabel} × {item.quantity}
                  {item.dyeLot ? ` • Lô ${item.dyeLot}` : ''}
                </div>
                {item.customOptions ? (
                  <div style={{ fontSize: '.78rem', color: '#1e654f', marginTop: '2px' }}>
                    Cá nhân hóa:{' '}
                    {[
                      item.customOptions.engravedName
                        ? `Thêu "${item.customOptions.engravedName}"`
                        : null,
                      item.customOptions.dressColor ? `Màu ${item.customOptions.dressColor}` : null,
                      item.customOptions.embroideryColor ? `Chỉ ${item.customOptions.embroideryColor}` : null,
                      item.customOptions.note,
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </div>
                ) : null}
                <div>
                  <button className="btn btn-outline" type="button" disabled={changingCart}
                    aria-label={`Giảm số lượng ${item.productName}`}
                    onClick={() => changeQuantity(item, item.quantity - 1)}>−</button>
                  <button className="btn btn-outline" type="button" disabled={changingCart || item.quantity >= 99}
                    aria-label={`Tăng số lượng ${item.productName}`}
                    onClick={() => changeQuantity(item, item.quantity + 1)}>+</button>
                  <button className="btn btn-outline" type="button" disabled={changingCart}
                    onClick={() => changeQuantity(item, 0)}>Xóa</button>
                </div>
              </div>
              <strong className="money">{formatVnd(item.lineTotalVnd)}</strong>
            </div>
          ))}
          <div style={{ marginTop: '14px', display: 'grid', gap: '6px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Tạm tính</span><strong className="money">{formatVnd(cart.subtotalVnd)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Phí giao hàng dự kiến</span><strong className="money">{formatVnd(cart.shippingFeeVnd)}</strong></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: '8px' }}><span>Tổng dự kiến</span><strong className="money">{formatVnd(cart.totalVnd)}</strong></div>
          </div>
        </section>

        <section className="surface" style={{ padding: '24px' }} aria-label="Tài khoản">
          <span className="eyebrow">Tài khoản thành viên</span>
          <h2>{session ? `Xin chào, ${session.user.fullName}` : registering ? 'Đăng ký thành viên' : 'Đăng nhập thành viên'}</h2>
          {session ? (
            <div className="muted">
              Email: <strong>{session.user.email}</strong>
              {session.user.emailVerified === false ? <div role="status">Email chưa xác minh. Kiểm tra hộp thư hoặc
                <button type="button" className="btn btn-outline" onClick={async () => {
                  const response = await fetch(`${DEFAULT_API_BASE}/auth/resend-verification`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: session.user.email }) });
                  setStatusMessage(response.ok ? 'Đã gửi lại hướng dẫn xác minh email.' : 'Chưa thể gửi lại email lúc này.');
                }}>Gửi lại email</button>
              </div> : null}
              <button className="btn btn-outline" type="button" onClick={logout}>Đăng xuất</button>
            </div>
          ) : (
            <form onSubmit={handleLogin} style={{ display: 'grid', gap: '12px' }}>
              {registering && <label className="field">Họ và tên
                <input required minLength={2} value={registerName} onChange={(event) => setRegisterName(event.target.value)} />
              </label>}
              <label>
                Email
                <input
                  aria-label="Email đăng nhập"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ width: '100%', minHeight: '42px', padding: '0 12px' }}
                />
              </label>
              <label>
                Mật khẩu
                <input
                  aria-label="Mật khẩu đăng nhập"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{ width: '100%', minHeight: '42px', padding: '0 12px' }}
                />
              </label>
              <button type="submit" className="btn btn-primary">
                {registering ? 'Tạo tài khoản' : 'Đăng nhập và gộp giỏ hàng'}
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setRegistering((value) => !value)}>
                {registering ? 'Đã có tài khoản' : 'Đăng ký tài khoản'}
              </button>
            </form>
          )}
        </section>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '24px',
          marginBottom: '32px',
        }}
      >
        <section className="surface" style={{ padding: '24px' }} aria-label="Thanh toán">
          <span className="eyebrow">Thông tin giao hàng</span>
          <h2>Hoàn tất đơn hàng</h2>
          <form onSubmit={handleCheckoutSubmit} style={{ display: 'grid', gap: '12px' }}>
            {session && addresses.length > 0 && (
              <div>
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
            <label>
              Người nhận
              <input
                aria-label="Người nhận"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
              />
            </label>
            <label>
              Số điện thoại
              <input
                aria-label="Số điện thoại"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
              />
            </label>
            <label>
              Địa chỉ
              <input
                aria-label="Địa chỉ nhận hàng"
                value={street}
                onChange={(e) => setStreet(e.target.value)}
                style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
              />
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label>
                Quận / Huyện
                <input
                  aria-label="Quận Huyện"
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
                />
              </label>
              <label>
                Phường / Xã
                <input aria-label="Phường Xã" value={ward} onChange={(e) => setWard(e.target.value)}
                  style={{ width: '100%', minHeight: '40px', padding: '0 10px' }} />
              </label>
              <label>
                Tỉnh / Thành phố
                <input
                  aria-label="Tỉnh Thành phố"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
                />
              </label>
            </div>
            <label>
              Phương thức thanh toán
              <select
                aria-label="Phương thức thanh toán"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'COD' | 'VNPAY_QR')}
                style={{ width: '100%', minHeight: '40px', padding: '0 10px' }}
              >
                {!hasCustomization && <option value="COD">Thanh toán khi nhận hàng (COD)</option>}
                {vnpayAvailable && <option value="VNPAY_QR">Thanh toán VNPAY QR (Sandbox)</option>}
              </select>
            </label>
            {hasCustomization && <p className="muted">Đơn cá nhân hóa yêu cầu thanh toán trước qua VNPAY.</p>}
            {shippingQuotes.length > 0 && <label className="field">Gói giao hàng
              <select aria-label="Gói giao hàng" value={carrierCode} onChange={(event) =>
                setCarrierCode(event.target.value as 'STANDARD' | 'EXPRESS')}>
                {shippingQuotes.map((quote) => <option key={quote.carrierCode} value={quote.carrierCode}>
                  {quote.serviceName} · {formatVnd(quote.feeVnd)} · dự kiến {quote.estimatedDeliveryDate}
                </option>)}
              </select>
            </label>}
            {session && <div className="field">
              <label>Tên địa chỉ<input value={addressLabel} maxLength={60} placeholder="Nhà, văn phòng..."
                onChange={(event) => setAddressLabel(event.target.value)} /></label>
              <button type="button" className="btn btn-outline" disabled={!addressLabel.trim()}
                onClick={saveAddress}>Lưu địa chỉ giao hàng</button>
            </div>}
            <label className="field">Mã giảm giá
              <input value={voucherCode} maxLength={40} placeholder="Ví dụ: MAYLEN10"
                onChange={(event) => setVoucherCode(event.target.value.trim().toUpperCase())} />
            </label>
            {vouchers.length > 0 && <label className="field">Voucher đánh giá giảm 10%
              <select value={vouchers.includes(voucherCode) ? voucherCode : ''}
                onChange={(event) => setVoucherCode(event.target.value)}>
                <option value="">Chọn voucher</option>
                {vouchers.map((code) => <option key={code} value={code}>{code}</option>)}
              </select>
            </label>}
            <p className="muted" style={{ margin: 0 }}>
              Tổng tiền và tình trạng còn hàng sẽ được cập nhật trước khi bạn đặt.
            </p>
            {!session && !onPlaceOrder && <p role="status" className="muted" style={{ margin: 0 }}>
              Đăng nhập hoặc tạo tài khoản để tiếp tục đặt hàng.
            </p>}
            {previewError && <p role="alert">{previewError}</p>}
            {preview && <CheckoutReview preview={preview} address={`${recipientName}, ${phone} · ${street}, ${ward}, ${district}, ${city}`} />}
            <button type="submit" className="btn btn-primary" disabled={placingOrder || (!onPlaceOrder && !preview) || (hasCustomization && !vnpayAvailable)}>
              Đặt hàng {paymentMethod}
            </button>
          </form>
        </section>

        <section className="surface" style={{ padding: '24px' }} aria-label="Đơn hàng của tôi">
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
                  {returnOrderCode === order.orderCode && <form onSubmit={submitReturnRequest} aria-label="Yêu cầu sau bán">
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
        </section>
      </div>

      {recommendations ? (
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

      {activityLogs.length > 0 ? (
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
