import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OrderTrackPage from './page';

const { getMemberSession, memberFetch } = vi.hoisted(() => ({
  getMemberSession: vi.fn(),
  memberFetch: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('code=ML-TEST01') }));
vi.mock('../../../../features/commerce/storefront-session', () => ({ getMemberSession, memberFetch }));

describe('order tracking', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    getMemberSession.mockReset();
    memberFetch.mockReset();
  });

  it('opens the signed-in customer’s own order without email OTP', async () => {
    getMemberSession.mockReturnValue({ user: { email: 'owner@example.com' } });
    memberFetch.mockResolvedValue(new Response(JSON.stringify({
      orderCode: 'ML-TEST01', status: 'PENDING', paymentMethod: 'COD', totalVnd: 98000,
      createdAt: '2026-12-17T06:00:00.000Z', shippingAddress: { city: 'Đà Lạt' },
      statusHistory: [{ status: 'PENDING', timestamp: '2026-12-17T06:00:00.000Z' }],
      items: [{ productName: 'Len cotton', productSlug: 'len-cotton', quantity: 1,
        unitPriceVnd: 68000, variantLabel: 'Cam' }],
    }), { status: 200 }));

    render(<OrderTrackPage />);

    expect(await screen.findByText('Trạng thái: Chờ xác nhận')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Chi tiết đơn hàng' })).toBeInTheDocument();
    expect(memberFetch).toHaveBeenCalledWith(expect.stringContaining('/orders/ML-TEST01'), { cache: 'no-store' });
    expect(screen.queryByRole('textbox', { name: 'Nhập mã đơn hàng' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Email đặt hàng' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gửi mã xác thực' })).not.toBeInTheDocument();
    expect(screen.queryByText('Nhập mã 6 số đã gửi đến email')).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Tiến độ đơn hàng' })).toHaveTextContent('Chờ xác nhận');
    expect(screen.getByRole('list', { name: 'Tiến độ đơn hàng' })).not.toHaveTextContent('Bước 1');
    expect(screen.getByRole('link', { name: 'Xem lại sản phẩm' }))
      .toHaveAttribute('href', '/products/len-cotton');
  });

  it('shows a delivery configuration error instead of claiming an OTP was sent', async () => {
    getMemberSession.mockReturnValue(null);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      message: 'Chưa cấu hình dịch vụ gửi email.',
    }), { status: 503 }));

    render(<OrderTrackPage />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Email đặt hàng' }), {
      target: { value: 'guest@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Gửi mã xác thực' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Chưa cấu hình dịch vụ gửi email.'));
    expect(screen.queryByText('Nhập mã 6 số đã gửi đến email')).not.toBeInTheDocument();
  });
});
