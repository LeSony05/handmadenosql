import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Category } from '../src/modules/categories/category.schema.js';
import { Order } from '../src/modules/orders/order.schema.js';
import { OrdersService } from '../src/modules/orders/orders.service.js';
import { Review } from '../src/modules/reviews/review.schema.js';
import { User } from '../src/modules/auth/user.schema.js';
import { Product } from '../src/modules/products/product.schema.js';

describe('Full NoSQL Commerce Pipeline (e2e against live MongoDB, Redis, Cassandra, Neo4j)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    await Promise.all([
      Category, Product, User, Order, Review,
    ].map((entity) => app.get<Model<unknown>>(getModelToken(entity.name)).init()));
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('registers a user, manages Redis guest/user carts with TTL, places and cancels a COD order, logs Cassandra activity, and fetches Neo4j recommendations', async () => {
    const uniqueEmail = `e2e.user.${Date.now()}@mayvalen.vn`;

    // 1. Register user (Stage 6)
    const registerRes = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'E2E Tester',
        email: uniqueEmail,
        password: 'password123',
        phone: '0909888777',
      });

    expect(registerRes.status).toBe(201);
    const userId = registerRes.body.user.id as string;
    const accessToken = registerRes.body.accessToken as string;

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.sub).toBe(userId);

    const unauthenticated = await request(app.getHttpServer()).get('/api/v1/orders');
    expect(unauthenticated.status).toBe(401);

    // 2. Guest cart is bound to a signed HttpOnly cookie and revalidated on merge.
    const guestSession = await request(app.getHttpServer()).post('/api/v1/carts/guest-session');
    expect(guestSession.status).toBe(201);
    expect(guestSession.headers['set-cookie']?.[0]).toContain('HttpOnly');
    const guestSessionId = guestSession.body.sessionId as string;
    const guestCookie = (guestSession.headers['set-cookie']?.[0] as string).split(';')[0];
    const guestAddRes = await request(app.getHttpServer())
      .post(`/api/v1/carts/guest/${guestSessionId}/items`)
      .send({
        productSlug: 'len-milk-cotton-125g',
        quantity: 2,
      });

    expect(guestAddRes.status).toBe(401);
    const guestPatchRes = await request(app.getHttpServer())
      .patch(`/api/v1/carts/guest/${guestSessionId}/items`)
      .send({ productSlug: 'len-milk-cotton-125g', quantity: 1 });
    expect(guestPatchRes.status).toBe(401);
    const guestDeleteRes = await request(app.getHttpServer())
      .delete(`/api/v1/carts/guest/${guestSessionId}/items/len-milk-cotton-125g`);
    expect(guestDeleteRes.status).toBe(401);
    expect((await request(app.getHttpServer()).get(`/api/v1/carts/guest/${guestSessionId}`)).status).toBe(401);
    const otherSession = await request(app.getHttpServer()).post('/api/v1/carts/guest-session');
    const otherCookie = (otherSession.headers['set-cookie']?.[0] as string).split(';')[0];
    expect((await request(app.getHttpServer()).get(`/api/v1/carts/guest/${guestSessionId}`)
      .set('Cookie', otherCookie)).status).toBe(401);
    const guestWithCookie = await request(app.getHttpServer())
      .post(`/api/v1/carts/guest/${guestSessionId}/items`).set('Cookie', guestCookie)
      .send({ productSlug: 'len-milk-cotton-125g', quantity: 1 });
    expect(guestWithCookie.status).toBe(201);
    expect((await request(app.getHttpServer()).get(`/api/v1/carts/guest/${guestSessionId}`)
      .set('Cookie', guestCookie)).body.itemCount).toBe(1);
    const unauthenticatedUserAdd = await request(app.getHttpServer())
      .post(`/api/v1/carts/user/${userId}/items`)
      .send({ productSlug: 'len-milk-cotton-125g', quantity: 1 });
    expect(unauthenticatedUserAdd.status).toBe(401);
    const userAddRes = await request(app.getHttpServer())
      .post(`/api/v1/carts/user/${userId}/items`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ productSlug: 'len-milk-cotton-125g', quantity: 2 });
    expect(userAddRes.status).toBe(201);
    expect(userAddRes.body.redisKey).toBe(`cart:user:${userId}`);
    expect(userAddRes.body.ttlSeconds).toBeGreaterThan(0);

    const mergeRes = await request(app.getHttpServer())
      .post('/api/v1/carts/merge')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('Cookie', guestCookie)
      .send({
        guestSessionId,
        userId,
      });
    expect(mergeRes.status).toBe(201);
    expect(mergeRes.body.redisKey).toBe(`cart:user:${userId}`);
    expect(mergeRes.body.itemCount).toBe(3);

    // 3. Place COD Order & Cancel PENDING order (Stage 7)
    const orderRes = await request(app.getHttpServer())
      .post('/api/v1/orders')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        userId,
        customerEmail: uniqueEmail,
        shippingAddress: {
          recipientName: 'E2E Tester',
          phone: '0909888777',
          street: '24 Trần Phú',
          district: 'Phường 3',
          ward: 'Phường 3',
          city: 'Đà Lạt',
        },
        items: [{ productSlug: 'len-milk-cotton-125g', quantity: 1 }],
      });

    expect(orderRes.status).toBe(201);
    const orderCode = orderRes.body.orderCode as string;
    expect(orderRes.body.status).toBe('PENDING');
    const cartAfterOrder = await request(app.getHttpServer())
      .get(`/api/v1/carts/user/${userId}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(cartAfterOrder.status).toBe(200);
    expect(cartAfterOrder.body.itemCount).toBe(2);

    const cancelRes = await request(app.getHttpServer())
      .post(`/api/v1/orders/${orderCode}/cancel`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(cancelRes.status).toBe(201);
    expect(cancelRes.body.status).toBe('CANCELLED');
    expect(cancelRes.body.inventoryRestored).toBe(true);

    // 4. Cassandra Activity Log (Stage 8)
    const activityRes = await request(app.getHttpServer())
      .post('/api/v1/activity')
      .send({
        actorId: userId,
        actionType: 'VIEW_PRODUCT',
        productSlug: 'len-milk-cotton-125g',
      });
    expect(activityRes.status).toBe(201);

    const historyRes = await request(app.getHttpServer())
      .get('/api/v1/activity')
      .set('Authorization', `Bearer ${accessToken}`)
      .query({ actorId: userId });
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.keyspace).toBe('handmade_activity');
    expect(historyRes.body.table).toBe('hoat_dong_nguoi_dung_theo_ngay');
    expect(historyRes.body.items.length).toBeGreaterThanOrEqual(1);

    // 5. Neo4j Recommendations (Stage 9)
    const recRes = await request(app.getHttpServer()).get(
      '/api/v1/recommendations/len-milk-cotton-125g',
    );
    expect(recRes.status).toBe(200);
    expect(recRes.body.items.length).toBeGreaterThan(0);
  });

  it('filters Mongo facets, protects ownership and completes a custom order through the artisan and review flows', async () => {
    const server = request(app.getHttpServer());
    const suffix = Date.now().toString(36);
    const category = `e2e-len-${suffix}`;
    const productSlug = `e2e-san-pham-${suffix}`;
    const customerEmails = [`buyer-${suffix}@example.invalid`, `artisan-${suffix}@example.invalid`, `other-${suffix}@example.invalid`];
    const login = await server.post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    expect(login.status).toBe(201);
    const admin = `Bearer ${login.body.accessToken}`;
    const root = (await server.get('/api/v1/categories')).body.items
      .find((item: { slug: string }) => item.slug === 'len-soi');
    let orderCode: string | undefined;
    try {
      const input = {
        slug: category, name: 'Len chạy thử', parentId: root.id, description: 'Danh mục kiểm thử',
        attributeTemplate: [{ key: 'fiber', label: 'Loại sợi', required: true, type: 'string' }],
      };
      const createdCategory = await server.post('/api/v1/categories').set('Authorization', admin).send(input);
      expect(createdCategory.status).toBe(201);
      expect(createdCategory.body.ancestors).toEqual([expect.objectContaining({ id: root.id })]);
      expect((await server.post('/api/v1/categories').set('Authorization', admin).send(input)).status).toBe(409);

      const product = {
        code: `E2E-${suffix}`, slug: productSlug, name: `Cotton nghiệm thu ${suffix}`, productType: 'yarn',
        categoryName: input.name, categorySlug: category, priceVnd: 50000, stock: 2,
        variants: [
          { sku: 'E2E-A', color: 'Hồng', weightOrSize: '50g', dyeLot: 'Lô A', priceVnd: 50000, stock: 1 },
          { sku: 'E2E-B', color: 'Tím', weightOrSize: '50g', dyeLot: 'Lô B', priceVnd: 55000, stock: 1 },
        ],
      };
      expect((await server.post('/api/v1/products').set('Authorization', admin).send(product)).status).toBe(400);
      expect((await server.post('/api/v1/products').set('Authorization', admin)
        .send({ ...product, attributes: { fiber: 'Cotton' } })).status).toBe(201);

      const catalog = await server.get('/api/v1/products/search').query({
        category, search: 'Cotton', attribute: 'fiber:Cotton', dyeLot: 'Lô A', maxPriceVnd: '50000', limit: '1',
      });
      expect(catalog.status).toBe(200);
      expect(catalog.body.total).toBe(1);
      expect(catalog.body.facets).toContainEqual({
        key: 'dyeLot', label: 'Lô nhuộm', options: [{ value: 'Lô A', count: 1 }, { value: 'Lô B', count: 1 }],
      });
      const parentCatalog = await server.get('/api/v1/products/search').query({ category: 'len-soi', search: suffix });
      expect(parentCatalog.body.items.some((item: { slug: string }) => item.slug === productSlug)).toBe(true);

      const register = (email: string) => ({ email, password: 'test-only-1234', fullName: 'Tài khoản kiểm thử' });
      const buyer = await server.post('/api/v1/auth/register').send(register(customerEmails[0]!));
      const outsider = await server.post('/api/v1/auth/register').send(register(customerEmails[2]!));
      const artisan = await server.post('/api/v1/auth/artisans').set('Authorization', admin).send(register(customerEmails[1]!));
      const artisanSession = await server.post('/api/v1/auth/login').send(register(customerEmails[1]!));
      const buyerAuth = `Bearer ${buyer.body.accessToken}`;
      const artisanAuth = `Bearer ${artisanSession.body.accessToken}`;
      const outsiderAuth = `Bearer ${outsider.body.accessToken}`;
      const checkout = {
        paymentMethod: 'VNPAY_QR',
        shippingAddress: {
          recipientName: 'Test Checkout', phone: '0901234567', street: '1 Đường thử', district: 'Phường 1', ward: 'Phường 1', city: 'Đà Lạt',
        },
        items: [{ productSlug, variantSku: 'E2E-A', quantity: 1, customOptions: { engravedName: 'Bé Mây' } }],
      };
      const savedAddress = await server.post('/api/v1/auth/addresses')
        .set('Authorization', buyerAuth).send({ ...checkout.shippingAddress, label: 'Nhà' });
      expect(savedAddress.status).toBe(201);
      expect((await server.get('/api/v1/auth/addresses').set('Authorization', outsiderAuth)).body.items).toEqual([]);
      expect((await server.get('/api/v1/auth/addresses').set('Authorization', buyerAuth)).body.items)
        .toContainEqual(expect.objectContaining({ id: savedAddress.body.id, label: 'Nhà' }));
      vi.stubEnv('VNPAY_TMN_CODE', 'DEMOV210');
      vi.stubEnv('VNPAY_HASH_SECRET', 'e2e-local-merchant-test-key');
      vi.stubEnv('VNPAY_RETURN_URL', 'https://store.example/cart');
      const attempts = await Promise.all([0, 1].map(() => server.post('/api/v1/orders/checkout')
        .set('Authorization', buyerAuth).send(checkout)));
      expect(attempts.map(({ status }) => status).sort()).toEqual([201, 409]);
      orderCode = attempts.find(({ status }) => status === 201)?.body.orderCode as string;
      const placed = attempts.find(({ status }) => status === 201)!.body;
      expect((await server.patch(`/api/v1/orders/${orderCode}/status`).set('Authorization', admin)
        .send({ status: 'CONFIRMED' })).status).toBe(409);
      expect(await app.get(OrdersService).recordVnpayPayment(placed.id, placed.totalVnd * 100, '1515150', true)).toBe('00');
      const inventory = await app.get<Model<Product>>(getModelToken(Product.name)).findOne({ slug: productSlug }).lean();
      expect(inventory?.variants.map(({ stock }) => stock)).toEqual([0, 1]);

      const change = (status: string, auth: string, extra = {}) => server.patch(`/api/v1/orders/${orderCode}/status`)
        .set('Authorization', auth).send({ status, ...extra });
      const review = {
        productSlug, orderCode, authorName: 'Người mua', rating: 5, comment: 'Len rất đẹp và đúng màu đặt.',
        photos: ['https://example.invalid/receipt.webp'],
      };
      expect((await server.get(`/api/v1/orders/${orderCode}/tracking`).set('Authorization', outsiderAuth)).status).toBe(404);
      expect((await change('PACKAGING', admin)).status).toBe(409);
      expect((await change('CRAFTING', admin, { craftingAssignedTo: {
        artisanId: artisan.body.id, artisanName: 'Sẽ lấy tên theo tài khoản',
      } })).status).toBe(200);
      expect((await server.post(`/api/v1/orders/${orderCode}/cancel`).set('Authorization', buyerAuth)).status).toBe(409);
      expect((await server.patch(`/api/v1/orders/${orderCode}/crafting-progress`)
        .set('Authorization', artisanAuth).send({ estimatedCompletionDate: '2026-12-12', note: 'Đã móc xong thân' })).status).toBe(200);
      expect((await change('PACKAGING', artisanAuth)).status).toBe(200);
      expect((await change('SHIPPING', admin)).status).toBe(409);
      expect((await change('SHIPPING', admin, { trackingNumber: 'TN-123' })).status).toBe(200);
      expect((await change('DELIVERED', admin)).status).toBe(200);
      expect((await change('COMPLETED', admin)).status).toBe(200);
      expect((await server.post('/api/v1/reviews').set('Authorization', outsiderAuth).send(review)).status).toBe(409);
      const savedReview = await server.post('/api/v1/reviews').set('Authorization', buyerAuth).send(review);
      expect(savedReview.status).toBe(201);
      expect(savedReview.body.voucherCode).toMatch(/^ML10[\da-f]{24}$/);
      expect((await server.post('/api/v1/reviews').set('Authorization', buyerAuth).send(review)).status).toBe(409);
      const reviewedProduct = await app.get<Model<Product>>(getModelToken(Product.name)).findOne({ slug: productSlug }).lean();
      expect(reviewedProduct?.recentReviews).toEqual([expect.objectContaining({ rating: 5, comment: review.comment })]);

      vi.stubEnv('VNPAY_TMN_CODE', 'DEMOV210');
      vi.stubEnv('VNPAY_HASH_SECRET', 'e2e-local-merchant-test-key');
      vi.stubEnv('VNPAY_RETURN_URL', 'https://store.example/cart');
      const qrOrder = await server.post('/api/v1/orders/checkout').set('Authorization', buyerAuth).send({
        ...checkout, paymentMethod: 'VNPAY_QR', voucherCode: savedReview.body.voucherCode,
        items: [{ productSlug, variantSku: 'E2E-B', quantity: 1 }],
      });
      expect(qrOrder.status, JSON.stringify(qrOrder.body)).toBe(201);
      expect(qrOrder.body.discountVnd).toBe(5500);
      expect((await server.get('/api/v1/reviews/vouchers').set('Authorization', buyerAuth)).body.items).toEqual([]);
      expect(new URL(qrOrder.body.paymentUrl).hostname).toBe('sandbox.vnpayment.vn');
      const amount = qrOrder.body.totalVnd * 100;
      const callback = (total: number) => {
        const query = {
          vnp_Amount: String(total), vnp_ResponseCode: '00', vnp_TmnCode: 'DEMOV210',
          vnp_TransactionNo: '1515151', vnp_TransactionStatus: '00', vnp_TxnRef: qrOrder.body.id as string,
        };
        const signature = createHmac('sha512', 'e2e-local-merchant-test-key')
          .update(new URLSearchParams(query).toString()).digest('hex');
        return server.get('/api/v1/orders/vnpay/ipn').query({ ...query, vnp_SecureHash: signature });
      };
      expect((await callback(amount + 100)).body.RspCode).toBe('04');
      expect((await callback(amount)).body.RspCode).toBe('00');
      expect((await callback(amount)).body.RspCode).toBe('02');
      const paid = await server.get(`/api/v1/orders/${qrOrder.body.orderCode}`).set('Authorization', buyerAuth);
      expect(paid.body).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID' });
      expect(paid.body.statusHistory.filter((entry: { actor: string }) => entry.actor === 'vnpay')).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
      await app.get<Model<Order>>(getModelToken(Order.name)).deleteMany({ 'items.productSlug': productSlug });
      await app.get<Model<Review>>(getModelToken(Review.name)).deleteOne({ productSlug });
      await app.get<Model<Product>>(getModelToken(Product.name)).deleteOne({ slug: productSlug });
      await app.get<Model<Category>>(getModelToken(Category.name)).deleteOne({ slug: category });
      await app.get<Model<User>>(getModelToken(User.name)).deleteMany({ email: { $in: customerEmails } });
    }
  });
});
