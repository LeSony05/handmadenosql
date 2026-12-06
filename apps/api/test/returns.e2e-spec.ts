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
import { ReturnRequestRecord } from '../src/modules/returns/return-request.schema.js';

describe('Checkout preview and after-sales on handmade_test', () => {
  let app: INestApplication;
  let orders: Model<Order>;
  let products: Model<Product>;
  let returns: Model<ReturnRequestRecord>;
  let customerToken: string;
  let adminToken: string;
  const address = { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
    district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    orders = app.get<Model<Order>>(getModelToken(Order.name));
    products = app.get<Model<Product>>(getModelToken(Product.name));
    returns = app.get<Model<ReturnRequestRecord>>(getModelToken(ReturnRequestRecord.name));
    await Promise.all([orders.init(), products.init(), returns.init()]);
    const customer = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người mua', email: `returns-${randomUUID()}@example.invalid`, password: 'test-only-1234',
    });
    customerToken = `Bearer ${customer.body.accessToken as string}`;
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    adminToken = `Bearer ${admin.body.accessToken as string}`;
  });
  afterEach(async () => { await app.close(); });

  async function checkout() {
    const suffix = randomUUID().slice(0, 8);
    const slug = `return-${suffix}`;
    await products.create({ code: `RT-${suffix}`, slug, name: 'Sản phẩm đổi trả', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock: 1, variants: [] });
    const items = [{ productSlug: slug, quantity: 1 }];
    const payload = { shippingAddress: address, items, paymentMethod: 'COD' };
    const preview = await request(app.getHttpServer()).post('/api/v1/orders/preview')
      .set('Authorization', customerToken).send({ ...payload, subtotalVnd: 1 });
    expect(preview.status).toBe(201);
    expect(preview.body).toMatchObject({ subtotalVnd: 50000, shippingFeeVnd: 50000, totalVnd: 100000 });
    const placed = await request(app.getHttpServer()).post('/api/v1/orders').set('Authorization', customerToken).send(payload);
    expect(placed.status).toBe(201);
    expect(placed.body.totalVnd).toBe(preview.body.totalVnd);
    return { slug, payload, id: placed.body.id as string, code: placed.body.orderCode as string };
  }

  function createRequest(code: string, kind: 'CANCEL_REQUEST' | 'RETURN_EXCHANGE' | 'REFUND_ONLY' = 'RETURN_EXCHANGE') {
    return request(app.getHttpServer()).post('/api/v1/returns').set('Authorization', customerToken).send({
      orderCode: code, kind, reason: 'SHOP_ERROR', detail: 'Sản phẩm bị lỗi đường may',
      photoUrls: ['https://example.invalid/evidence.jpg'],
    });
  }

  function review(id: string, body: object) {
    return request(app.getHttpServer()).patch(`/api/v1/returns/${id}/review`).set('Authorization', adminToken).send(body);
  }

  it('blocks wrong status, expired 7-day window and duplicate open requests', async () => {
    const order = await checkout();
    expect((await createRequest(order.code)).status).toBe(409);
    await orders.updateOne({ _id: order.id }, { $set: { status: 'DELIVERED', 'shipping.deliveredAt': new Date(Date.now() - 8 * 24 * 3600_000) } });
    expect((await createRequest(order.code)).status).toBe(409);
    await orders.updateOne({ _id: order.id }, { $set: { 'shipping.deliveredAt': new Date() } });
    expect((await createRequest(order.code)).status).toBe(201);
    expect((await createRequest(order.code)).status).toBe(409);
    const stranger = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người khác', email: `stranger-${randomUUID()}@example.invalid`, password: 'test-only-1234',
    });
    expect((await request(app.getHttpServer()).post('/api/v1/returns')
      .set('Authorization', `Bearer ${stranger.body.accessToken as string}`).send({
        orderCode: order.code, kind: 'REFUND_ONLY', reason: 'SHOP_ERROR', detail: 'Sản phẩm bị lỗi rõ ràng',
      })).status).toBe(404);
  });

  it('approves, receives, restocks and refunds with an audit trail exactly once', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: { status: 'DELIVERED', 'shipping.deliveredAt': new Date() } });
    const created = await createRequest(order.code);
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    expect((await review(id, { status: 'REJECTED' })).status).toBe(400);
    expect((await review(id, { status: 'APPROVED' })).status).toBe(200);
    expect((await review(id, { status: 'ITEM_RECEIVED', restock: true })).status).toBe(200);
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
    expect((await review(id, { status: 'ITEM_RECEIVED', restock: true })).status).toBe(409);
    const refunded = await review(id, { status: 'REFUNDED', refundReference: 'REF-12345', refundAmountVnd: 100000 });
    expect(refunded.status).toBe(200);
    expect(refunded.body.auditTrail.map((step: { to: string }) => step.to)).toEqual(['PENDING', 'APPROVED', 'ITEM_RECEIVED', 'REFUNDED']);
    expect(await returns.findById(id).lean()).toMatchObject({ status: 'REFUNDED', refundReference: 'REF-12345' });
  });

  it('cancels a pending COD order directly, restores stock, and records the request', async () => {
    const order = await checkout();
    const response = await createRequest(order.code, 'CANCEL_REQUEST');
    expect(response.status).toBe(201);
    expect(response.body.status).toBe('APPROVED');
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CANCELLED', inventoryRestored: true });
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
  });

  it('creates a pending refund for a paid VNPAY cancellation before crafting', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: { paymentMethod: 'VNPAY_QR', paymentStatus: 'PAID', status: 'CONFIRMED' } });
    const response = await createRequest(order.code, 'CANCEL_REQUEST');
    expect(response.status).toBe(201);
    expect(response.body.status).toBe('PENDING_REFUND');
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'PAID', inventoryRestored: true });
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
    const refunded = await review(response.body.id as string,
      { status: 'REFUNDED', refundReference: 'VNPAY-REF-01', refundAmountVnd: 100000 });
    expect(refunded.status).toBe(200);
  });

  it('restricts personalized returns to shop or transit faults', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: {
      status: 'DELIVERED', 'shipping.deliveredAt': new Date(), 'items.0.customOptions': { engravedName: 'An' },
    } });
    const response = await request(app.getHttpServer()).post('/api/v1/returns').set('Authorization', customerToken).send({
      orderCode: order.code, kind: 'RETURN_EXCHANGE', reason: 'OTHER', detail: 'Không còn thích màu này',
    });
    expect(response.status).toBe(409);
  });
});
