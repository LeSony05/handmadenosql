import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Order } from '../src/modules/orders/order.schema.js';
import { Product } from '../src/modules/products/product.schema.js';
import { Voucher } from '../src/modules/vouchers/voucher.schema.js';
import { MongooseOrdersRepository } from '../src/modules/orders/orders.repository.js';
import { StockMovement } from '../src/modules/orders/stock-movement.schema.js';

describe('Checkout transaction and concurrency on handmade_test', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let orders: Model<Order>;
  let vouchers: Model<Voucher>;
  let movements: Model<StockMovement>;
  const address = {
    recipientName: 'Người kiểm thử', phone: '0901234567', street: '12 Đường thử',
    district: 'Quận 1', ward: 'Phường Bến Nghé', city: 'TP. Hồ Chí Minh',
  };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    orders = app.get<Model<Order>>(getModelToken(Order.name));
    vouchers = app.get<Model<Voucher>>(getModelToken(Voucher.name));
    movements = app.get<Model<StockMovement>>(getModelToken(StockMovement.name));
    await Promise.all([products.init(), orders.init(), vouchers.init(), movements.init()]);
  });

  afterEach(async () => { await app.close(); });

  async function buyer() {
    const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người kiểm thử', email: `buyer-${randomUUID()}@example.invalid`, password: 'test-only-1234',
    });
    expect(response.status).toBe(201);
    return `Bearer ${response.body.accessToken as string}`;
  }

  async function product(stock: number, variant: boolean) {
    const suffix = randomUUID().slice(0, 8);
    const slug = `concurrency-${suffix}`;
    const sku = `TEST-${suffix}`;
    await products.create({
      code: sku, slug, name: 'Sản phẩm tranh mua', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock,
      variants: variant ? [{ sku, color: 'Hồng', weightOrSize: '50g', priceVnd: 50000, stock }] : [],
    });
    return { slug, sku };
  }

  it.each([false, true])('keeps stock nonnegative when two buyers compete for the last %s item', async (variant) => {
    const item = await product(1, variant);
    const [first, second] = await Promise.all([buyer(), buyer()]);
    const payload = { shippingAddress: address, totalVnd: 1, subtotalVnd: 1,
      shippingFeeVnd: 0, discountVnd: 9999999,
      items: [{ productSlug: item.slug, quantity: 1,
        ...(variant ? { variantSku: item.sku } : {}) }] };
    const results = await Promise.all([first, second].map((token) => request(app.getHttpServer())
      .post('/api/v1/orders').set('Authorization', token).send(payload)));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(results.find(({ status }) => status === 201)?.body.totalVnd).toBe(80000);
    const saved = await products.findOne({ slug: item.slug }).lean();
    expect(saved?.stock).toBe(0);
    if (variant) expect(saved?.variants[0]?.stock).toBe(0);
    expect(await orders.countDocuments({ 'items.productSlug': item.slug })).toBe(1);
    expect(await movements.countDocuments({ productSlug: item.slug, type: 'RESERVE' })).toBe(1);
  });

  it('returns one order for concurrent retries with the same Idempotency-Key and rejects changed payload', async () => {
    const item = await product(1, false);
    const token = await buyer();
    const key = randomUUID();
    const payload = { shippingAddress: address, items: [{ productSlug: item.slug, quantity: 1 }] };
    const send = (body: object) => request(app.getHttpServer()).post('/api/v1/orders/checkout')
      .set('Authorization', token).set('Idempotency-Key', key).send(body);
    const [a, b] = await Promise.all([send(payload), send(payload)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect(a.body.id).toBe(b.body.id);
    expect(await orders.countDocuments({ idempotencyKey: key })).toBe(1);
    expect((await products.findOne({ slug: item.slug }).lean())?.stock).toBe(0);
    expect(await movements.countDocuments({ productSlug: item.slug, type: 'RESERVE' })).toBe(1);
    expect((await send({ ...payload, voucherCode: 'MAYLEN10' })).status).toBe(409);
  });

  it('requires explicit consent when one yarn color uses different dye lots', async () => {
    const suffix = randomUUID().slice(0, 8);
    const slug = `dye-lot-${suffix}`;
    const firstSku = `LOT-${suffix}-A`;
    const secondSku = `LOT-${suffix}-B`;
    await products.create({ code: `LOT-${suffix}`, slug, name: 'Len màu hồng', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock: 5, variants: [
        { sku: firstSku, color: 'Hồng', weightOrSize: '100g', dyeLot: 'A', priceVnd: 50000, stock: 3 },
        { sku: secondSku, color: 'Hồng', weightOrSize: '100g', dyeLot: 'B', priceVnd: 50000, stock: 2 },
      ] });
    const token = await buyer();
    const payload = { shippingAddress: address, items: [
      { productSlug: slug, variantSku: firstSku, quantity: 3 },
      { productSlug: slug, variantSku: secondSku, quantity: 2 },
    ] };
    const rejected = await request(app.getHttpServer()).post('/api/v1/orders')
      .set('Authorization', token).send(payload);
    expect(rejected.status).toBe(409);
    expect((await products.findOne({ slug }).lean())?.stock).toBe(5);
    const accepted = await request(app.getHttpServer()).post('/api/v1/orders')
      .set('Authorization', token).send({ ...payload, acceptMixedDyeLots: true });
    expect(accepted.status).toBe(201);
    expect(accepted.body.items.map((item: { dyeLot: string }) => item.dyeLot)).toEqual(['A', 'B']);
    expect((await products.findOne({ slug }).lean())?.stock).toBe(0);
  });

  it('claims the final voucher use atomically and rolls it back when order insert fails', async () => {
    const item = await product(3, false);
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    const code = `LAST-${randomUUID().slice(0, 8).toUpperCase()}`;
    const created = await request(app.getHttpServer()).post('/api/v1/vouchers')
      .set('Authorization', `Bearer ${admin.body.accessToken as string}`)
      .send({ code, discountType: 'fixed', discountValue: 5000, minOrderVnd: 0, usageLimit: 1 });
    expect(created.status).toBe(201);
    const [first, second] = await Promise.all([buyer(), buyer()]);
    const payload = { shippingAddress: address, voucherCode: code,
      items: [{ productSlug: item.slug, quantity: 1 }] };
    const results = await Promise.all([first, second].map((token) => request(app.getHttpServer())
      .post('/api/v1/orders').set('Authorization', token).send(payload)));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await vouchers.findOne({ code }).lean())?.usedCount).toBe(1);
    expect((await products.findOne({ slug: item.slug }).lean())?.stock).toBe(2);

    const secondCode = `ROLL-${randomUUID().slice(0, 8).toUpperCase()}`;
    await vouchers.create({ code: secondCode, description: 'Rollback test', discountType: 'fixed',
      discountValue: 5000, minOrderVnd: 0, maxDiscountVnd: 5000, active: true, usedCount: 0, usageLimit: 1 });
    const repository = app.get(MongooseOrdersRepository);
    const originalCreate = repository.createOrder.bind(repository);
    repository.createOrder = async () => { throw new Error('simulated insert failure'); };
    try {
      const failed = await request(app.getHttpServer()).post('/api/v1/orders')
        .set('Authorization', first).send({ ...payload, voucherCode: secondCode });
      expect(failed.status).toBe(500);
    } finally {
      repository.createOrder = originalCreate;
    }
    expect((await vouchers.findOne({ code: secondCode }).lean())?.usedCount).toBe(0);
    expect((await products.findOne({ slug: item.slug }).lean())?.stock).toBe(2);
  });

  it('enforces per-user and expiry limits for public vouchers', async () => {
    const item = await product(4, false);
    const code = `USER-${randomUUID().slice(0, 8).toUpperCase()}`;
    await vouchers.create({ code, description: 'One use per customer', discountType: 'fixed',
      discountValue: 5000, minOrderVnd: 0, maxDiscountVnd: 5000,
      active: true, usedCount: 0, usageLimit: 3, perUserLimit: 1 });
    const token = await buyer();
    const another = await buyer();
    const payload = { shippingAddress: address, voucherCode: code,
      items: [{ productSlug: item.slug, quantity: 1 }] };
    const send = (auth: string) => request(app.getHttpServer()).post('/api/v1/orders')
      .set('Authorization', auth).send(payload);
    const firstOrder = await send(token);
    expect(firstOrder.status).toBe(201);
    expect((await send(token)).status).toBe(409);
    expect((await send(another)).status).toBe(201);
    expect((await vouchers.findOne({ code }).lean())?.usedCount).toBe(2);
    const cancellation = await request(app.getHttpServer()).post(`/api/v1/orders/${firstOrder.body.orderCode as string}/cancel`)
      .set('Authorization', token);
    expect(cancellation.status, JSON.stringify(cancellation.body)).toBe(201);
    expect((await vouchers.findOne({ code }).lean())?.usedCount).toBe(1);
    expect((await send(token)).status).toBe(201);
    expect((await vouchers.findOne({ code }).lean())?.usedCount).toBe(2);

    const expiredCode = `OLD-${randomUUID().slice(0, 8).toUpperCase()}`;
    await vouchers.create({ code: expiredCode, description: 'Expired', discountType: 'fixed',
      discountValue: 5000, minOrderVnd: 0, maxDiscountVnd: 5000,
      active: true, usedCount: 0, expiresAt: new Date(Date.now() - 60_000) });
    expect((await request(app.getHttpServer()).post('/api/v1/orders').set('Authorization', token)
      .send({ ...payload, voucherCode: expiredCode })).status).toBe(409);
    expect((await products.findOne({ slug: item.slug }).lean())?.stock).toBe(2);
  });
});
