import { describe, expect, it } from 'vitest';
import {
  ActivityEventSchema,
  CartItemInputSchema,
  CreateOrderInputSchema,
  CreateReviewInputSchema,
  OrderAnalyticsResponseSchema,
  OrderStatusSchema,
  RecommendationResponseSchema,
  RegisterInputSchema,
  VerifyEmailInputSchema,
  ResetPasswordInputSchema,
  ChangePasswordInputSchema,
  PublicOrderLookupSchema,
  IdempotencyKeySchema,
  VoucherInputSchema,
  UserRoleSchema,
} from '../src/index.js';

describe('shared commerce contracts (Stages 6-9)', () => {
  it('validates one-use account tokens, password changes and private order lookup inputs', () => {
    expect(VerifyEmailInputSchema.safeParse({ token: 'short' }).success).toBe(false);
    expect(ResetPasswordInputSchema.safeParse({ token: 'x'.repeat(43), newPassword: 'short' }).success).toBe(false);
    expect(ChangePasswordInputSchema.safeParse({ currentPassword: 'old', newPassword: 'newpassword123' }).success).toBe(true);
    expect(PublicOrderLookupSchema.safeParse({ orderCode: 'ML-12345678' }).success).toBe(false);
    expect(PublicOrderLookupSchema.safeParse({ orderCode: 'ML-12345678', phoneLast4: '4567' }).success).toBe(false);
    expect(PublicOrderLookupSchema.parse({ orderCode: 'ML-12345678', email: 'BUYER@EXAMPLE.COM' }).email).toBe('buyer@example.com');
  });
  it('validates registration, cart item input, and order COD input', () => {
    const reg = RegisterInputSchema.parse({
      fullName: 'An Nguyễn',
      email: 'AN.NGUYEN@EMAIL.COM',
      password: 'password123',
      phone: '0901234567',
    });
    expect(reg.email).toBe('an.nguyen@email.com');
    expect(RegisterInputSchema.safeParse({ ...reg, phone: 'abcdefghi' }).success).toBe(false);
    expect(RegisterInputSchema.safeParse({ ...reg, password: 'x'.repeat(129) }).success).toBe(false);

    const cartItem = CartItemInputSchema.parse({
      productSlug: 'len-milk-cotton-125g',
      quantity: 2,
    });
    expect(cartItem.quantity).toBe(2);

    const order = CreateOrderInputSchema.parse({
      userId: 'user-1',
      shippingAddress: {
        recipientName: 'An Nguyễn',
        phone: '0901234567',
        street: '12 Nguyễn Văn Bảo',
        district: 'Gò Vấp',
        ward: 'Phường 5',
        city: 'TP. Hồ Chí Minh',
      },
      items: [{ productSlug: 'len-milk-cotton-125g', quantity: 1 }],
    });
    expect(order.paymentMethod).toBe('COD');
    expect(CreateOrderInputSchema.parse({ ...order, voucherCode: 'MAYLEN10' }).voucherCode).toBe('MAYLEN10');
    expect(CreateOrderInputSchema.parse({ ...order, voucherCode: 'ML106b143e96b01d675e7211e248' }).voucherCode)
      .toBe('ML106B143E96B01D675E7211E248');
    expect(CreateOrderInputSchema.safeParse({ ...order, voucherCode: 'MAYLEN10!' }).success).toBe(false);
  });

  it('validates review, Cassandra activity event, and Neo4j recommendation schemas', () => {
    const review = CreateReviewInputSchema.parse({
      productSlug: 'len-milk-cotton-125g',
      orderCode: 'ML-1048',
      authorName: 'Minh Anh',
      rating: 5,
      comment: 'Len mềm, màu san hô rất xinh!',
    });
    expect(review.rating).toBe(5);

    const activity = ActivityEventSchema.parse({
      actorId: 'user-1',
      dayBucket: '2026-11-22',
      occurredAt: new Date().toISOString(),
      eventId: 'evt-1',
      actionType: 'VIEW_PRODUCT',
      productSlug: 'len-milk-cotton-125g',
      storageEngine: 'cassandra',
    });
    expect(activity.dayBucket).toBe('2026-11-22');

    const rec = RecommendationResponseSchema.parse({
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
          reason: 'Khách xem cùng nhiều nhất (Neo4j Graph)',
          score: 12,
        },
      ],
    });
    expect(rec.sourceEngine).toBe('neo4j');
  });

  it('validates customOptions max 25 chars, 7-state handmade lifecycle, artisan role, review photos, and analytics', () => {
    expect(UserRoleSchema.parse('artisan')).toBe('artisan');
    expect(OrderStatusSchema.parse('CRAFTING')).toBe('CRAFTING');
    expect(OrderStatusSchema.parse('PACKAGING')).toBe('PACKAGING');

    const customItem = CartItemInputSchema.parse({
      productSlug: 'thu-bong-tho-tai-dai',
      quantity: 1,
      customOptions: {
        engravedName: 'Bé Bắp 2026',
        embroideryColor: '#FFD700',
        dressColor: 'Hồng Pastel',
        note: 'Kèm thiệp chúc mừng',
      },
    });
    expect(customItem.customOptions?.engravedName).toBe('Bé Bắp 2026');

    expect(() =>
      CartItemInputSchema.parse({
        productSlug: 'thu-bong-tho-tai-dai',
        quantity: 1,
        customOptions: {
          engravedName: 'Tên thêu dài vượt quá hai mươi lăm ký tự cho phép',
        },
      }),
    ).toThrow();

    const vnpayOrder = CreateOrderInputSchema.parse({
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
          productSlug: 'thu-bong-tho-tai-dai',
          quantity: 1,
          customOptions: { engravedName: 'Bé Bắp' },
        },
      ],
    });
    expect(vnpayOrder.paymentMethod).toBe('VNPAY_QR');

    const reviewWithPhotos = CreateReviewInputSchema.parse({
      productSlug: 'thu-bong-tho-tai-dai',
      orderCode: 'ML-1001',
      authorName: 'Phương Linh',
      rating: 5,
      comment: 'Thỏ len thêu tên rất đẹp!',
      photos: ['https://cdn.example.com/unbox-1.webp', 'https://cdn.example.com/unbox-2.jpg'],
    });
    expect(reviewWithPhotos.photos).toHaveLength(2);

    expect(() =>
      CreateReviewInputSchema.parse({
        productSlug: 'thu-bong-tho-tai-dai',
        orderCode: 'ML-1001',
        authorName: 'Phương Linh',
        rating: 5,
        comment: 'Thỏ len thêu tên rất đẹp!',
        photos: ['https://cdn.example.com/malware.exe'],
      }),
    ).toThrow();

    const analytics = OrderAnalyticsResponseSchema.parse({
      monthlyRevenue: [
        {
          month: '2026-10',
          totalRevenueVnd: 1200000,
          totalOrders: 4,
          totalItemsSold: 9,
          averageOrderValueVnd: 300000,
        },
      ],
      topYarns: [
        {
          sku: 'LEN-001-CORAL-125',
          productName: 'Len Milk Cotton 125g',
          totalQuantitySold: 12,
          totalSalesValueVnd: 816000,
        },
      ],
      customOrderRatio: [
        {
          orderType: 'Đơn làm theo yêu cầu (Custom Handmade)',
          orderCount: 2,
          totalRevenueVnd: 600000,
          percentageOfOrders: 50,
        },
      ],
    });
    expect(analytics.topYarns[0]?.sku).toBe('LEN-001-CORAL-125');
  });

  it('checks checkout keys, ward and voucher limits', () => {
    expect(IdempotencyKeySchema.safeParse('c7f4aab1-bc03-4a44-82b6-f332b252a66d').success).toBe(true);
    expect(IdempotencyKeySchema.safeParse('not-a-key').success).toBe(false);
    expect(VoucherInputSchema.safeParse({
      code: ' MAYLEN10 ', discountType: 'percent', discountValue: 10,
      usageLimit: 1, perUserLimit: 1,
      startsAt: '2026-12-01T00:00:00.000Z', expiresAt: '2026-12-31T00:00:00.000Z',
    }).success).toBe(true);
    expect(VoucherInputSchema.safeParse({
      code: 'MAYLEN10', discountType: 'percent', discountValue: 10,
      startsAt: '2026-12-31T00:00:00.000Z', expiresAt: '2026-12-01T00:00:00.000Z',
    }).success).toBe(false);
  });
});
