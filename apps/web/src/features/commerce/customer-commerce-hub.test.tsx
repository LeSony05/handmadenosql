import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CustomerCommerceHub } from './customer-commerce-hub';

afterEach(() => vi.unstubAllGlobals());

describe('CustomerCommerceHub (Stages 6-9 UI)', () => {
  it('blocks shop vouchers below the minimum while keeping earned and manual codes available', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => {
      if (input.includes('/vouchers?activeOnly=true')) return Response.json({ items: [{
        id: 'v1', code: 'MAYLEN10', description: 'Giảm 10%', discountType: 'percent',
        discountValue: 10, minOrderVnd: 150000, maxDiscountVnd: 60000, active: true, usedCount: 0,
      }] });
      if (input.includes('/reviews/vouchers')) return Response.json({ items: ['REVIEW10'] });
      if (input.includes('/auth/addresses')) return Response.json({ items: [] });
      return Response.json({}, { status: 404 });
    }));

    render(<CustomerCommerceHub
      onPlaceOrder={vi.fn()}
      initialSession={{ accessToken: 'token', refreshToken: 'refresh', expiresInSeconds: 3600,
        user: { id: 'u1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer', status: 'active' } }}
      initialCart={{ ownerType: 'user', ownerId: 'u1', redisKey: 'cart:user:u1', ttlSeconds: 3600,
        items: [], itemCount: 0, subtotalVnd: 0, shippingFeeVnd: 0, totalVnd: 0 }}
    />);

    const codeInput = screen.getByRole('combobox', { name: 'Mã giảm giá' });
    expect(screen.queryByLabelText('Chọn mã có sẵn')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Xem mã giảm giá có sẵn' }));
    const shopOption = await screen.findByRole('option', { name: /MAYLEN10 Giảm 10%/ });
    expect(shopOption).toBeDisabled();
    expect(shopOption).toHaveTextContent('Cần thêm 150.000đ');
    expect(await screen.findByRole('option', { name: /REVIEW10 Voucher đánh giá/ })).toBeInTheDocument();
    fireEvent.click(shopOption);
    expect(codeInput).toHaveValue('');
    fireEvent.click(screen.getByRole('option', { name: /REVIEW10 Voucher đánh giá/ }));
    expect(codeInput).toHaveValue('REVIEW10');
    fireEvent.change(codeInput, { target: { value: 'other20' } });
    expect(codeInput).toHaveValue('OTHER20');
  });

  it('allows choosing a shop voucher once the selected order meets its minimum', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async (input: string) => {
      if (input.includes('/vouchers?activeOnly=true')) return Response.json({ items: [{
        id: 'v1', code: 'MAYLEN10', description: 'Giảm 10%', discountType: 'percent',
        discountValue: 10, minOrderVnd: 150000, maxDiscountVnd: 60000, active: true, usedCount: 0,
      }] });
      return Response.json({ items: [] });
    }));
    render(<CustomerCommerceHub onPlaceOrder={vi.fn()}
      initialSession={{ accessToken: 'token', refreshToken: 'refresh', expiresInSeconds: 3600,
        user: { id: 'u1', fullName: 'Minh Anh', email: 'minh@example.com', role: 'customer', status: 'active' } }}
      initialCart={{ ownerType: 'user', ownerId: 'u1', redisKey: 'cart:user:u1', ttlSeconds: 3600,
        items: [{ productId: 'p1', productSlug: 'len', productCode: 'LEN', productName: 'Len',
          variantSku: 'LEN-1', variantLabel: 'Hồng', unitPriceVnd: 200000, quantity: 1,
          lineTotalVnd: 200000, visualTheme: 'coral' }],
        itemCount: 1, subtotalVnd: 200000, shippingFeeVnd: 30000, totalVnd: 230000 }} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Xem mã giảm giá có sẵn' }));
    const option = screen.getByRole('option', { name: /MAYLEN10 Giảm 10%/ });
    expect(option).toBeEnabled();
    fireEvent.click(option);
    expect(screen.getByRole('combobox', { name: 'Mã giảm giá' })).toHaveValue('MAYLEN10');
  });

  it('shows customer totals, places a COD order, and cancels a PENDING order', async () => {
    const onPlaceOrder = vi.fn().mockResolvedValue({
      id: 'ord-99',
      orderCode: 'ML-9901',
      status: 'PENDING',
      paymentMethod: 'COD',
      shippingAddress: {
        recipientName: 'Minh Anh',
        phone: '0902345678',
        street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp',
        city: 'TP. Hồ Chí Minh',
      },
      items: [],
      subtotalVnd: 136000,
      shippingFeeVnd: 30000,
      totalVnd: 166000,
      inventoryRestored: false,
      createdAt: new Date().toISOString(),
    });
    const onCancelOrder = vi.fn();

    render(
      <CustomerCommerceHub
        onPlaceOrder={onPlaceOrder}
        onCancelOrder={onCancelOrder}
        initialCart={{
          ownerType: 'guest',
          ownerId: 'guest-demo-session',
          redisKey: 'cart:guest:guest-demo-session',
          ttlSeconds: 259200,
          items: [{ productId: 'p1', productSlug: 'len-milk-cotton-125g', productCode: 'LEN-1',
            productName: 'Len Milk Cotton 125g', variantSku: 'LEN-CORAL', variantLabel: 'Cam san hô',
            unitPriceVnd: 68000, quantity: 2, lineTotalVnd: 136000, visualTheme: 'coral' }],
          itemCount: 2,
          subtotalVnd: 136000,
          shippingFeeVnd: 30000,
          totalVnd: 166000,
        }}
        initialRecommendations={{
          targetSlug: 'len-milk-cotton-125g',
          sourceEngine: 'neo4j',
          items: [
            {
              productSlug: 'len-milk-cotton-mint',
              productName: 'Len Milk Cotton Mint',
              categorySlug: 'len-soi',
              categoryName: 'Len sợi',
              priceVnd: 68000,
              visualTheme: 'mint',
              reason: 'Khách xem & mua cùng trên đồ thị Neo4j',
              score: 12,
            },
          ],
        }}
      />,
    );

    expect(screen.getByText('Tạm tính')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Tài khoản' })).not.toBeInTheDocument();
    expect(screen.getAllByText('136.000đ')).toHaveLength(2);
    expect(screen.queryByText('cart:guest:guest-demo-session')).not.toBeInTheDocument();
    expect(screen.getByText('Len Milk Cotton Mint')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Người nhận'), { target: { value: 'Minh Anh' } });
    fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: '0902345678' } });
    fireEvent.change(screen.getByLabelText('Địa chỉ nhận hàng'), { target: { value: '12 Nguyễn Văn Bảo' } });
    fireEvent.change(screen.getByLabelText('Phường Xã'), { target: { value: 'Phường 5' } });
    const checkoutBtn = screen.getByRole('button', { name: /Đặt hàng COD/i });
    fireEvent.click(checkoutBtn);

    expect(onPlaceOrder).toHaveBeenCalled();
    const cancelBtn = await screen.findByRole('button', { name: /Hủy đơn ML-9901/i });
    expect(screen.getByRole('link', { name: 'Xem tiến độ đơn ML-9901' })).toHaveAttribute('href', '/orders/track?code=ML-9901');
    fireEvent.click(cancelBtn);

    expect(onCancelOrder).toHaveBeenCalledWith('ML-9901');
    expect(await screen.findByText('Đã hủy')).toBeInTheDocument();
  });
});
