import { fireEvent, render, screen } from '@testing-library/react';
import type { OrderPreview } from '@handmade/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { CheckoutReview, CustomerCommerceHub } from './customer-commerce-hub';

describe('Checkout review and after-sales form', () => {
  it('shows the authoritative final total with voucher, shipping, SKU and dye lot', () => {
    const preview = { items: [{ productId: 'p1', productSlug: 'len', productCode: 'LEN-1',
      productName: 'Len cotton', variantSku: 'LEN-PINK', variantLabel: 'Hồng', dyeLot: 'LOT-12',
      unitPriceVnd: 68000, quantity: 2, lineTotalVnd: 136000, visualTheme: 'coral',
      customOptions: { engravedName: 'An' } }], subtotalVnd: 136000, discountVnd: 10000,
      voucherCode: 'SALE10', shippingFeeVnd: 30000, totalVnd: 156000,
      shipping: { carrierCode: 'STANDARD', carrierName: 'Mây & Len', serviceName: 'Giao tiêu chuẩn',
        feeVnd: 30000, estimatedDeliveryDate: '2026-12-10', leadTimeDays: 5 } } as OrderPreview;
    render(<CheckoutReview preview={preview} address="12 Đường thử, Quận 1" />);
    expect(screen.getByText(/LEN-PINK/)).toHaveTextContent('LOT-12');
    expect(screen.getByText(/Tổng thanh toán cuối cùng/)).toHaveTextContent('156.000');
    expect(screen.getByText(/Voucher SALE10/)).toHaveTextContent('10.000');
    expect(screen.getByText(/Giao hàng Giao tiêu chuẩn/)).toHaveTextContent('30.000');
    expect(screen.getByText(/Hàng cá nhân hóa cần thanh toán VNPAY/)).toBeInTheDocument();
  });

  it('opens the return request form for a delivered customer order', () => {
    const session = { accessToken: 'access', refreshToken: 'refresh', expiresInSeconds: 900,
      user: { id: 'user1', fullName: 'An', email: 'an@example.com', role: 'customer', status: 'active' } } as const;
    render(<CustomerCommerceHub initialSession={session} initialOrders={[{
      id: 'order1', orderCode: 'ML-12345678', status: 'DELIVERED', paymentMethod: 'COD',
      shippingAddress: { recipientName: 'An', phone: '0901234567', street: '12 Test', district: 'Quận 1', city: 'HCM' },
      items: [], subtotalVnd: 50000, shippingFeeVnd: 30000, totalVnd: 80000,
      inventoryRestored: false, createdAt: new Date().toISOString(),
    }]} onPlaceOrder={vi.fn()} onCancelOrder={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yêu cầu hủy / đổi trả' }));
    expect(screen.getByRole('form', { name: 'Yêu cầu sau bán' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gửi yêu cầu' })).toBeInTheDocument();
  });
});
