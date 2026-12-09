import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CustomerCommerceHub } from './customer-commerce-hub';

describe('CustomerCommerceHub (Stages 6-9 UI)', () => {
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
          items: [],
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

    expect(screen.getByText('Tổng dự kiến')).toBeInTheDocument();
    expect(screen.getByText('166.000đ')).toBeInTheDocument();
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
