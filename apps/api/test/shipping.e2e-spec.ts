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

describe('Shipping, returns and COD on handmade_test', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let orders: Model<Order>;
  let customerToken: string;
  let adminToken: string;
  const address = { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
    district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    orders = app.get<Model<Order>>(getModelToken(Order.name));
    await Promise.all([products.init(), orders.init()]);
    const customer = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người mua', email: `shipping-${randomUUID()}@example.invalid`, password: 'test-only-1234',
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
    const slug = `shipping-${suffix}`;
    await products.create({ code: `SH-${suffix}`, slug, name: 'Len ship', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock: 1, variants: [] });
    const quote = await request(app.getHttpServer()).post('/api/v1/shipping/quote').send({
      city: address.city, district: address.district, items: [{ productSlug: slug, quantity: 1 }], subtotalVnd: 50000,
    });
    expect(quote.status).toBe(201);
    const created = await request(app.getHttpServer()).post('/api/v1/orders').set('Authorization', customerToken).send({
      shippingAddress: address, items: [{ productSlug: slug, quantity: 1 }], paymentMethod: 'COD', carrierCode: 'STANDARD',
    });
    expect(created.status).toBe(201);
    expect(created.body.shippingFeeVnd).toBe(quote.body.quotes[0].feeVnd);
    expect(created.body.shipping.estimatedDeliveryDate).toBe(quote.body.quotes[0].estimatedDeliveryDate);
    return { slug, id: created.body.id as string, code: created.body.orderCode as string };
  }

  async function status(code: string, next: string, extra: Record<string, unknown> = {}) {
    return request(app.getHttpServer()).patch(`/api/v1/orders/${code}/status`)
      .set('Authorization', adminToken).send({ status: next, ...extra });
  }

  it('retries failed delivery and keeps COD as receivable until remittance', async () => {
    const order = await checkout();
    expect((await status(order.code, 'CONFIRMED')).status).toBe(200);
    expect((await status(order.code, 'PACKAGING')).status).toBe(200);
    expect((await status(order.code, 'SHIPPING', { trackingNumber: 'TRACK-001', carrierCode: 'STANDARD' })).status).toBe(200);
    expect((await status(order.code, 'DELIVERY_FAILED', { deliveryFailureReason: 'Không liên hệ được người nhận' })).status).toBe(200);
    expect((await status(order.code, 'SHIPPING', { trackingNumber: 'TRACK-001', redeliveryCustomerConfirmed: true,
      redeliveryScheduledFor: new Date(Date.now() + 86_400_000).toISOString(), redeliveryFeeVnd: 0 })).status).toBe(200);
    expect((await status(order.code, 'DELIVERED')).status).toBe(200);
    let saved = await orders.findById(order.id).lean();
    expect(saved?.shipping?.deliveryAttempts).toBe(2);
    expect(saved?.codStatus).toBe('PENDING_COLLECTION');
    expect(saved?.paymentStatus).toBe('PENDING');
    expect((await status(order.code, 'COMPLETED')).status).toBe(409);
    expect((await request(app.getHttpServer()).patch(`/api/v1/orders/${order.code}/cod-status`)
      .set('Authorization', customerToken).send({ status: 'REMITTED_TO_SHOP' })).status).toBe(403);
    const collected = await request(app.getHttpServer()).patch(`/api/v1/orders/${order.code}/cod-status`)
      .set('Authorization', adminToken).send({ status: 'COLLECTED_BY_CARRIER', collectedVnd: saved?.codAmountVnd });
    expect(collected.status).toBe(200);
    const remitted = await request(app.getHttpServer()).patch(`/api/v1/orders/${order.code}/cod-status`)
      .set('Authorization', adminToken).send({ status: 'REMITTED_TO_SHOP', feeVnd: 5000,
        remittedVnd: (saved?.codAmountVnd ?? 0) - 5000, reconciliationReference: 'COD-REF-001' });
    expect(remitted.status).toBe(200);
    saved = await orders.findById(order.id).lean();
    expect(saved?.codStatus).toBe('REMITTED_TO_SHOP');
    expect(saved?.paymentStatus).toBe('PAID');
    expect(saved?.codDifferenceVnd).toBe(0);
    expect((await status(order.code, 'COMPLETED')).status).toBe(200);
  });

  it('marks failed delivery returned without automatically selling the uninspected item', async () => {
    const order = await checkout();
    await status(order.code, 'CONFIRMED');
    await status(order.code, 'PACKAGING');
    await status(order.code, 'SHIPPING', { trackingNumber: 'TRACK-002' });
    await status(order.code, 'DELIVERY_FAILED', { deliveryFailureReason: 'Khách từ chối nhận' });
    expect((await status(order.code, 'RETURNED', { restockReturnedItems: true })).status).toBe(409);
    expect((await status(order.code, 'RETURNED', { restockReturnedItems: false })).status).toBe(409);
    expect((await status(order.code, 'RETURNED', { returnReceivedConfirmed: true })).status).toBe(409);
    expect((await status(order.code, 'RETURNED', { restockReturnedItems: false,
      returnReceivedConfirmed: true, returnReceiptNote: 'Kiện nguyên, sản phẩm cần kiểm tra lại' })).status).toBe(200);
    expect((await status(order.code, 'RETURNED', { restockReturnedItems: true })).status).toBe(409);
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(0);
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'RETURNED', codStatus: 'FAILED',
      inventoryRestored: false, shipping: { returnReceiptNote: 'Kiện nguyên, sản phẩm cần kiểm tra lại' } });
  });
});
