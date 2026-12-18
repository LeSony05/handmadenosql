import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Order } from '../src/modules/orders/order.schema.js';
import { GhnCarrierAdapter, CarrierTransientError } from '../src/modules/shipping/carriers/ghn.adapter.js';

describe('GHN webhook on handmade_test', () => {
  let app: INestApplication;
  let orders: Model<Order>;
  let orderCode: string;
  let trackingNumber: string;
  const previous = { enabled: process.env.GHN_ENABLED, token: process.env.GHN_TOKEN,
    shop: process.env.GHN_SHOP_ID, webhook: process.env.GHN_WEBHOOK_TOKEN };
  beforeEach(async () => {
    process.env.GHN_ENABLED = 'true'; process.env.GHN_TOKEN = 'test-only-token';
    process.env.GHN_SHOP_ID = '12345'; process.env.GHN_WEBHOOK_TOKEN = 'test-only-webhook-secret';
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication()); await app.init();
    orders = app.get<Model<Order>>(getModelToken(Order.name));
    const suffix = randomUUID().slice(0, 8); orderCode = `GHN-${suffix}`; trackingNumber = `TRACK-${suffix}`;
    await orders.create({ orderCode, status: 'SHIPPING', paymentMethod: 'COD', paymentStatus: 'PENDING',
      codStatus: 'PENDING_COLLECTION', shippingAddress: { recipientName: 'Khách', phone: '0901234567',
        street: '12 Đường thử', district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' },
      shipping: { carrierCode: 'GHN', carrierName: 'GHN', serviceName: 'Giao hàng', trackingNumber,
        estimatedDeliveryDate: '2026-12-15', deliveryAttempts: 1, trackingEvents: [] },
      trackingNumber, items: [], subtotalVnd: 100000, shippingFeeVnd: 30000, totalVnd: 130000,
      statusHistory: [] });
  });
  afterEach(async () => {
    await app.close();
    for (const [key, value] of Object.entries({ GHN_ENABLED: previous.enabled, GHN_TOKEN: previous.token,
      GHN_SHOP_ID: previous.shop, GHN_WEBHOOK_TOKEN: previous.webhook })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  function event(status: string, time: string) { return { ShopID: 12345, OrderCode: trackingNumber,
    ClientOrderCode: orderCode, Type: 'switch_status', Time: time, Status: status,
    Description: status, Reason: status === 'delivery_fail' ? 'Không liên hệ được' : '',
    ...(status === 'delivered' ? { CODAmount: 130000 } : {}) }; }
  function post(body: object, token = 'test-only-webhook-secret') {
    return request(app.getHttpServer()).post('/api/v1/shipping/webhooks/ghn').set('x-ghn-webhook-token', token).send(body);
  }
  it('rejects a wrong token, shop ID and mismatched tracking code', async () => {
    expect((await post(event('picked', '2026-12-06T01:00:00.000Z'), 'wrong')).status).toBe(401);
    expect((await post({ ...event('picked', '2026-12-06T01:00:00.000Z'), ShopID: 9 })).status).toBe(401);
    expect((await post({ ...event('picked', '2026-12-06T01:00:00.000Z'), OrderCode: 'other' })).status).toBe(404);
  });
  it('stores movement once and maps failure, re-delivery and delivered COD', async () => {
    for (const [index, status] of ['picking', 'picked', 'storing', 'transporting', 'delivering'].entries()) {
      expect((await post(event(status, `2026-12-06T0${index + 1}:00:00.000Z`))).body.status).toBe('SHIPPING');
    }
    const picked = event('picked', '2026-12-06T02:00:00.000Z');
    expect((await post(picked)).body.applied).toBe(false);
    expect((await post(event('delivery_fail', '2026-12-06T06:00:00.000Z'))).body.status).toBe('DELIVERY_FAILED');
    expect((await post(event('delivered', '2026-12-06T07:00:00.000Z'))).body.status).toBe('DELIVERED');
    const stored = await orders.findOne({ orderCode }).lean();
    expect(stored?.shipping?.trackingEvents).toHaveLength(7);
    expect(stored?.codStatus).toBe('COLLECTED_BY_CARRIER');
    expect(stored?.statusHistory.map((item) => item.status)).toEqual(['DELIVERY_FAILED', 'DELIVERED']);
  });
  it('maps returned without automatically restocking', async () => {
    expect((await post(event('transporting', '2026-12-06T01:00:00.000Z'))).body.status).toBe('SHIPPING');
    expect((await post(event('return', '2026-12-06T02:00:00.000Z'))).body.status).toBe('RETURNED');
    expect((await post(event('returned', '2026-12-06T03:00:00.000Z'))).body.status).toBe('RETURNED');
    const stored = await orders.findOne({ orderCode }).lean();
    expect(stored).toMatchObject({ codStatus: 'FAILED', inventoryRestored: false });
  });
  it('creates a shipment for PACKAGING admin, stores ETA, and retries idempotently', async () => {
    await orders.updateOne({ orderCode }, { $set: { status: 'PACKAGING' } });
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    const token = `Bearer ${admin.body.accessToken as string}`;
    const adapter = app.get(GhnCarrierAdapter);
    const create = vi.spyOn(adapter, 'createShipment').mockResolvedValue({ trackingNumber,
      estimatedDeliveryDate: '2026-12-16', carrierCode: 'GHN' });
    const payload = { weightGrams: 500, lengthCm: 20, widthCm: 15, heightCm: 10 };
    expect((await request(app.getHttpServer()).post(`/api/v1/orders/${orderCode}/shipment`).send(payload)).status).toBe(401);
    const first = await request(app.getHttpServer()).post(`/api/v1/orders/${orderCode}/shipment`).set('Authorization', token).send(payload);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'SHIPPING', trackingNumber, shipping: { estimatedDeliveryDate: '2026-12-16', carrierCode: 'GHN' } });
    const repeated = await request(app.getHttpServer()).post(`/api/v1/orders/${orderCode}/shipment`).set('Authorization', token).send(payload);
    expect(repeated.status).toBe(201);
    expect(create).toHaveBeenCalledTimes(1);
    await orders.updateOne({ orderCode }, { $set: { status: 'PACKAGING', shipping: { carrierCode: 'STANDARD',
      carrierName: 'Mây & Len', serviceName: 'Giao tiêu chuẩn', estimatedDeliveryDate: '2026-12-15', deliveryAttempts: 0 } } });
    create.mockRejectedValueOnce(new CarrierTransientError('GHN timeout'));
    const fallback = await request(app.getHttpServer()).post(`/api/v1/orders/${orderCode}/shipment`).set('Authorization', token)
      .send({ ...payload, manualTrackingNumber: 'MANUAL-123' });
    expect(fallback.status).toBe(201);
    expect(fallback.body.shipping).toMatchObject({ carrierCode: 'STANDARD', trackingNumber: 'MANUAL-123' });
  });
});
