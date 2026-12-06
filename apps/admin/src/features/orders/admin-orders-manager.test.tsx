import { fireEvent, render, screen } from '@testing-library/react';
import type { OrderDetail } from '@handmade/shared-types';
import { describe, expect, it, vi } from 'vitest';
import { AdminOrdersManager } from './admin-orders-manager';

const sampleOrders: OrderDetail[] = [
  {
    id: 'ord-1',
    orderCode: 'ML-1048',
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
    subtotalVnd: 207000,
    shippingFeeVnd: 30000,
    totalVnd: 237000,
    inventoryRestored: false,
    createdAt: new Date().toISOString(),
  },
];

describe('AdminOrdersManager (Stage 7 & 10 Admin Order Operations)', () => {
  it('renders COD orders with formatted integer VND totals and confirms PENDING orders', () => {
    const onUpdateOrderStatus = vi.fn();
    render(
      <AdminOrdersManager
        orders={sampleOrders}
        onUpdateOrderStatus={onUpdateOrderStatus}
      />,
    );

    expect(screen.getByText('ML-1048')).toBeInTheDocument();
    expect(screen.getByText('237.000đ')).toBeInTheDocument();

    const confirmBtn = screen.getByRole('button', { name: /Xác nhận đơn/i });
    fireEvent.click(confirmBtn);

    expect(onUpdateOrderStatus).toHaveBeenCalledWith('ML-1048', 'CONFIRMED');
  });
});
