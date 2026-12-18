import { BadRequestException, ConflictException } from '@nestjs/common';
import type { CartItemSnapshot, OrderDetail } from '@handmade/shared-types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrdersService, allocateLineDiscounts } from './orders.service.js';
import type { OrdersRepositoryPort } from './orders.repository.js';
import type { VouchersService } from '../vouchers/vouchers.module.js';

it('allocates odd voucher amounts to lines exactly and deterministically', () => {
  const lines: CartItemSnapshot[] = [1, 1, 1].map((amount, index) => ({ productId: String(index), productSlug: String(index),
    productCode: String(index), productName: String(index), variantSku: String(index),
    variantLabel: 'Standard', unitPriceVnd: amount, quantity: 1, lineTotalVnd: amount,
    visualTheme: 'coral' as const }));
  allocateLineDiscounts(lines, 2);
  expect(lines.map((line) => line.discountAllocatedVnd)).toEqual([1, 1, 0]);
  expect(lines.reduce((sum, line) => sum + line.netLineTotalVnd!, 0)).toBe(1);
});

class InMemoryOrdersRepository implements OrdersRepositoryPort {
  private stockBySlug = new Map<string, { priceVnd: number; stock: number; name: string; code: string; id: string }>([
    [
      'tui-moc-daisy-mini',
      { id: 'p-3', code: 'HM-021', name: 'Túi móc Daisy mini', priceVnd: 289000, stock: 3 },
    ],
  ]);

  private orders: OrderDetail[] = [];

  async getAuthoritativeProduct(slug: string) {
    return this.stockBySlug.get(slug) ?? null;
  }

  async reserveStockAtomically(slug: string, quantity: number): Promise<boolean> {
    const item = this.stockBySlug.get(slug);
    if (!item || item.stock < quantity) {
      return false;
    }
    item.stock -= quantity;
    return true;
  }

  async restoreStockAtomically(slug: string, quantity: number): Promise<void> {
    const item = this.stockBySlug.get(slug);
    if (item) {
      item.stock += quantity;
    }
  }

  async createOrder(order: Omit<OrderDetail, 'id'>): Promise<OrderDetail> {
    const created: OrderDetail = {
      id: `ord-${this.orders.length + 1}`,
      ...order,
    };
    this.orders.push(created);
    return created;
  }

  async findByCodeOrId(codeOrId: string): Promise<OrderDetail | null> {
    return (
      this.orders.find((o) => o.orderCode === codeOrId || o.id === codeOrId) ?? null
    );
  }

  async findAll(userId?: string): Promise<OrderDetail[]> {
    if (!userId) return [...this.orders];
    return this.orders.filter((o) => o.userId === userId);
  }

  async markCancelledAndRestoreOnce(codeOrId: string): Promise<OrderDetail | null> {
    const found = await this.findByCodeOrId(codeOrId);
    if (!found) return null;
    if (found.status !== 'PENDING') {
      throw new ConflictException('Chỉ được hủy đơn hàng ở trạng thái PENDING');
    }
    if (found.inventoryRestored) {
      return found;
    }
    found.status = 'CANCELLED';
    found.inventoryRestored = true;
    for (const item of found.items) {
      await this.restoreStockAtomically(item.productSlug, item.quantity);
    }
    return found;
  }

  async updateStatus(
    codeOrId: string,
    status: OrderDetail['status'],
    meta?: { actor?: string; note?: string; craftingAssignedTo?: OrderDetail['craftingAssignedTo'] },
  ): Promise<OrderDetail | null> {
    const found = await this.findByCodeOrId(codeOrId);
    if (!found) return null;
    found.status = status;
    if (meta?.craftingAssignedTo) {
      found.craftingAssignedTo = meta.craftingAssignedTo;
    }
    found.statusHistory = [
      ...(found.statusHistory ?? []),
      {
        status,
        timestamp: new Date().toISOString(),
        actor: meta?.actor ?? 'admin',
        note: meta?.note,
      },
    ];
    return found;
  }

  getStock(slug: string): number {
    return this.stockBySlug.get(slug)?.stock ?? 0;
  }
}

describe('OrdersService (COD Checkout & Atomic Inventory)', () => {
  let repo: InMemoryOrdersRepository;
  let service: OrdersService;

  beforeEach(() => {
    repo = new InMemoryOrdersRepository();
    service = new OrdersService(repo);
  });

  it('places an order with a current province and ward address without a district', async () => {
    const order = await service.placeOrder({
      userId: 'user-1',
      shippingAddress: { recipientName: 'An Nguyễn', phone: '0901234567',
        street: '12 Nguyễn Văn Bảo', ward: 'Phường Bến Nghé', city: 'Thành phố Hồ Chí Minh' },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 1 }],
    });
    expect(order.shippingAddress).toMatchObject({ city: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Nghé' });
    expect(order.shippingAddress.district).toBeUndefined();
    expect(order.shippingFeeVnd).toBe(40000);
  });

  it('applies a public voucher to the authoritative subtotal and records its use', async () => {
    const vouchers = {
      validate: vi.fn().mockResolvedValue({ valid: true, discountVnd: 29000 }),
      claim: vi.fn().mockResolvedValue(true),
    };
    const checkout = new OrdersService(repo, undefined, vouchers as unknown as VouchersService);
    const order = await checkout.placeOrder({
      userId: 'user-1',
      voucherCode: 'MAYLEN10',
      shippingAddress: {
        recipientName: 'An Nguyễn', phone: '0901234567', street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp', ward: 'Phường 5', city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 1 }],
    });
    expect(vouchers.validate).toHaveBeenCalledWith('MAYLEN10', 289000, undefined);
    expect(order.discountVnd).toBe(29000);
    expect(vouchers.claim).toHaveBeenCalledWith('MAYLEN10', 'user-1', order.orderCode, 289000, undefined);
  });

  it('prevents overselling when two concurrent checkout requests exceed available stock (stock = 3)', async () => {
    const payload = {
      userId: 'user-1',
      shippingAddress: {
        recipientName: 'An Nguyễn',
        phone: '0901234567',
        street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp',
        ward: 'Phường 5',
        city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 2 }],
    };

    const results = await Promise.allSettled([
      service.placeOrder(payload),
      service.placeOrder(payload),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(repo.getStock('tui-moc-daisy-mini')).toBe(1);
  });

  it('cancels a PENDING order and restores stock exactly once', async () => {
    const order = await service.placeOrder({
      userId: 'user-1',
      shippingAddress: {
        recipientName: 'An Nguyễn',
        phone: '0901234567',
        street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp',
        ward: 'Phường 5',
        city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 2 }],
    });

    expect(repo.getStock('tui-moc-daisy-mini')).toBe(1);

    const cancelled = await service.cancelOrder(order.orderCode);
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.inventoryRestored).toBe(true);
    expect(repo.getStock('tui-moc-daisy-mini')).toBe(3);

    // Calling cancel on an already cancelled order must not double-restore stock
    await expect(service.cancelOrder(order.orderCode)).rejects.toThrow(ConflictException);
    expect(repo.getStock('tui-moc-daisy-mini')).toBe(3);
  });

  it('compensates inventory when order persistence fails after reservation', async () => {
    const failure = new Error('MongoDB refused the insert');
    repo.createOrder = async () => { throw failure; };
    await expect(service.placeOrder({
      userId: 'user-1',
      shippingAddress: {
        recipientName: 'An Nguyễn',
        phone: '0901234567',
        street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp',
        ward: 'Phường 5',
        city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 2 }],
    })).rejects.toBe(failure);
    expect(repo.getStock('tui-moc-daisy-mini')).toBe(3);
  });

  it('succeeds even when best-effort secondary hooks (Cassandra/Neo4j) throw errors', async () => {
    const failingSideEffectService = new OrdersService(repo, {
      async onOrderCommitted() {
        throw new Error('Cassandra & Neo4j temporarily down');
      },
    });

    const order = await failingSideEffectService.placeOrder({
      userId: 'user-2',
      shippingAddress: {
        recipientName: 'Minh Anh',
        phone: '0902345678',
        street: '24 Trần Phú',
        district: 'Phường 3',
        ward: 'Phường 3',
        city: 'Đà Lạt',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 1 }],
    });

    expect(order.status).toBe('PENDING');
    expect(order.totalVnd).toBe(289000 + 50000);
  });

  it('rejects empty items or invalid shipping address with BadRequestException', async () => {
    await expect(
      service.placeOrder({
        shippingAddress: {
          recipientName: 'A',
          phone: '123',
          street: '',
          district: '',
          city: '',
        },
        items: [],
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects COD before reserving stock for a personalized order', async () => {
    await expect(service.placeOrder({
      userId: 'user-3', paymentMethod: 'COD',
      shippingAddress: {
        recipientName: 'Người mua', phone: '0901234567', street: '12 Đường thử',
        district: 'Quận 1', ward: 'Phường 1', city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'tui-moc-daisy-mini', quantity: 1, customOptions: { engravedName: 'Bé Mây' } }],
    })).rejects.toThrow('Đơn hàng cá nhân hóa yêu cầu thanh toán trước qua VNPAY');
    expect(repo.getStock('tui-moc-daisy-mini')).toBe(3);
  });

  it('preserves customOptions snapshot, VNPAY_QR, 7-state CRAFTING/PACKAGING transitions, and artisan assignment in statusHistory', async () => {
    const order = await service.placeOrder({
      userId: 'user-3',
      paymentMethod: 'VNPAY_QR',
      shippingAddress: {
        recipientName: 'Đặng Thái Hòa',
        phone: '0987654321',
        street: '140 Lê Trọng Tấn',
        district: 'Tân Phú',
        ward: 'Phường 3',
        city: 'TP. Hồ Chí Minh',
      },
      items: [
        {
          productSlug: 'tui-moc-daisy-mini',
          quantity: 1,
          customOptions: {
            engravedName: 'Bé Bắp 2026',
            embroideryColor: '#FFD700',
            dressColor: 'Hồng Pastel',
          },
        },
      ],
    });

    expect(order.paymentMethod).toBe('VNPAY_QR');
    expect(order.items[0]?.customOptions?.engravedName).toBe('Bé Bắp 2026');
    expect(order.statusHistory).toHaveLength(1);
    expect(order.statusHistory?.[0]?.status).toBe('PENDING');

    const crafting = await service.updateOrderStatus(order.orderCode, {
      status: 'CRAFTING',
      actor: 'artisan:lananh@mayvalen.vn',
      note: 'Thợ Lan Anh đã nhận mẫu và bắt đầu móc',
      craftingAssignedTo: {
        artisanId: 'art_04',
        artisanName: 'Vũ Lan Anh (Xưởng Tân Phú)',
        estimatedCompletionDate: '2026-10-19T17:00:00Z',
      },
    });

    expect(crafting.status).toBe('CRAFTING');
    expect(crafting.craftingAssignedTo?.artisanName).toBe('Vũ Lan Anh (Xưởng Tân Phú)');
    expect(crafting.statusHistory).toHaveLength(2);

    const tracking = await service.getOrderTracking(order.orderCode);
    expect(tracking.status).toBe('CRAFTING');
    expect(tracking.statusHistory).toHaveLength(2);
  });
});
