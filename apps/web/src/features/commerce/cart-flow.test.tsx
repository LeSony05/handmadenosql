import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CartSnapshot } from '@handmade/shared-types';
import { CartPage } from './cart-page';
import { CustomerCommerceHub } from './customer-commerce-hub';
import { cartLineKey, getCheckoutSelection, saveCheckoutSelection } from './cart-selection';

const guestId = 'a'.repeat(64);
const cart: CartSnapshot = {
  ownerType: 'guest', ownerId: guestId, redisKey: `cart:guest:${guestId}`, ttlSeconds: 3600,
  items: [
    { productId: 'p1', productSlug: 'len-cotton', productCode: 'LEN-1', productName: 'Len Cotton',
      variantSku: 'LEN-CORAL', variantLabel: 'Cam san hô', unitPriceVnd: 68000,
      quantity: 2, lineTotalVnd: 136000, visualTheme: 'coral' },
    { productId: 'p2', productSlug: 'bo-kit-tulip', productCode: 'KIT-1', productName: 'Bộ kit Tulip',
      variantSku: 'KIT-PINK', variantLabel: 'Hồng', unitPriceVnd: 159000,
      quantity: 1, lineTotalVnd: 159000, visualTheme: 'mint' },
  ],
  itemCount: 3, subtotalVnd: 295000, shippingFeeVnd: 30000, totalVnd: 325000,
};

function mockCartApi(divisionsAvailable = true) {
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => {
    if (input === 'https://tinhthanhpho.com/api/v1/new-provinces?limit=100' && !divisionsAvailable)
      return Response.json({}, { status: 503 });
    if (input === 'https://tinhthanhpho.com/api/v1/new-provinces?limit=100') return Response.json({ data: [
      { code: '01', name: 'Hà Nội', type: 'Thành phố' },
      { code: '79', name: 'Hồ Chí Minh', type: 'Thành phố' },
    ] });
    if (input === 'https://tinhthanhpho.com/api/v1/new-provinces/79/wards?limit=500') return Response.json({ data: [
      { code: '26734', name: 'Bến Nghé', type: 'Phường' },
      { code: '26740', name: 'Tân Định', type: 'Phường' },
    ] });
    if (input.endsWith('/carts/guest-session')) return Response.json({ sessionId: guestId });
    if (input.includes(`/carts/guest/${guestId}`)) return Response.json(cart);
    if (input.includes('/shipping/quote')) return Response.json({ quotes: [
      { carrierCode: 'STANDARD', carrierName: 'Mây & Len', serviceName: 'Giao tiêu chuẩn',
        feeVnd: 40000, estimatedDeliveryDate: '2026-12-20', leadTimeDays: 0 },
      { carrierCode: 'EXPRESS', carrierName: 'Mây & Len', serviceName: 'Giao nhanh',
        feeVnd: 60000, estimatedDeliveryDate: '2026-12-19', leadTimeDays: 0 },
    ] });
    if (input.includes('/activity')) return Response.json({ items: [] });
    if (input.includes('/recommendations')) return Response.json({ items: [] });
    return Response.json({}, { status: 404 });
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

it('allows manual province and ward entry when the divisions API is unavailable', async () => {
  mockCartApi(false);
  saveCheckoutSelection([cartLineKey(cart.items[0]!)]);
  render(<CustomerCommerceHub checkoutSelectionOnly initialCart={cart} />);

  expect(await screen.findByRole('textbox', { name: 'Tỉnh Thành phố' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Phường Xã' })).toBeInTheDocument();
  expect(screen.getByText(/Bạn có thể nhập tỉnh và phường\/xã thủ công/)).toBeInTheDocument();
});

it('counts only checked cart lines and enables Mua hàng after choosing one', async () => {
  mockCartApi();
  render(<CartPage />);

  const first = await screen.findByRole('checkbox', { name: 'Chọn Len Cotton, Cam san hô' });
  const second = screen.getByRole('checkbox', { name: 'Chọn Bộ kit Tulip, Hồng' });
  expect(screen.getByRole('button', { name: 'Mua hàng' })).toBeDisabled();
  fireEvent.click(first);

  expect(first).toBeChecked();
  expect(second).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Mua hàng' })).toBeEnabled();
  expect(screen.getAllByText('136.000đ')).toHaveLength(2);
  expect(getCheckoutSelection()).toEqual([cartLineKey(cart.items[0]!)]);
});

it('shows only selected products on the separate checkout step', async () => {
  mockCartApi();
  saveCheckoutSelection([cartLineKey(cart.items[1]!)]);
  render(<CustomerCommerceHub checkoutSelectionOnly initialCart={cart} />);

  const summary = await screen.findByRole('region', { name: 'Sản phẩm thanh toán' });
  expect(within(summary).getByText('Bộ kit Tulip')).toBeInTheDocument();
  expect(within(summary).queryByText('Len Cotton')).not.toBeInTheDocument();
  expect(within(summary).getAllByText('159.000đ')).toHaveLength(2);

  fireEvent.change(screen.getByLabelText('Người nhận'), { target: { value: 'An' } });
  fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: '0901234567' } });
  fireEvent.change(screen.getByLabelText('Địa chỉ nhận hàng'), { target: { value: '12 Đường thử' } });
  const province = await screen.findByRole('combobox', { name: 'Tỉnh / Thành phố' });
  fireEvent.change(province, { target: { value: 'ho chi minh' } });
  expect(await screen.findByRole('option', { name: 'Thành phố Hồ Chí Minh' })).toBeInTheDocument();
  fireEvent.keyDown(province, { key: 'Enter' });
  expect(province).toHaveValue('Thành phố Hồ Chí Minh');
  const ward = await screen.findByRole('combobox', { name: 'Phường / Xã / Đặc khu' });
  await waitFor(() => expect(ward).toBeEnabled());
  fireEvent.change(ward, { target: { value: 'ben nghe' } });
  fireEvent.click(await screen.findByRole('option', { name: 'Phường Bến Nghé' }));
  expect(ward).toHaveValue('Phường Bến Nghé');

  await waitFor(() => expect(within(summary).getByText('40.000đ')).toBeInTheDocument());
  expect(within(summary).getByText(/chậm nhất 20\/12\/2026/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Gói giao hàng' }),
    { target: { value: 'EXPRESS' } });
  expect(within(summary).getByText('60.000đ')).toBeInTheDocument();

  await waitFor(() => {
    const previewCall = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/orders/guest/preview'));
    expect(previewCall).toBeDefined();
    const payload = JSON.parse(String(previewCall?.[1]?.body));
    expect(payload.items).toEqual([{ productSlug: 'bo-kit-tulip', variantSku: 'KIT-PINK', quantity: 1 }]);
    expect(payload.shippingAddress).toMatchObject({ city: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Nghé' });
    expect(payload.shippingAddress).not.toHaveProperty('district');
  });

  fireEvent.change(province, { target: { value: 'ha noi' } });
  await waitFor(() => expect(within(summary).getByText('Chờ địa chỉ')).toBeInTheDocument());
  expect(ward).toBeDisabled();
});
