import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Product } from '../src/modules/products/product.schema.js';
import { ProviderEmailTransport } from '../src/modules/notifications/email.service.js';

describe('Shop delivery staff permissions and handoff on handmade_test', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let adminToken: string;
  let customerToken: string;
  let customerEmail: string;
  let driverToken: string;
  let otherDriverToken: string;
  let driverId: string;
  let otherDriverId: string;
  let code: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    await products.init();
    const server = app.getHttpServer();
    const admin = await request(server).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    expect(admin.status).toBe(201);
    adminToken = `Bearer ${admin.body.accessToken as string}`;
    customerEmail = `delivery-customer-${randomUUID()}@example.invalid`;
    const customer = await request(server).post('/api/v1/auth/register').send({
      fullName: 'Khách giao hàng', email: customerEmail, password: 'test-only-1234',
    });
    customerToken = `Bearer ${customer.body.accessToken as string}`;
    async function driver(name: string) {
      const created = await request(server).post('/api/v1/auth/delivery-staff').set('Authorization', adminToken).send({
        fullName: name, email: `delivery-${randomUUID()}@example.invalid`, phone: '0901234567', password: 'test-only-1234',
      });
      expect(created.status).toBe(201);
      const login = await request(server).post('/api/v1/auth/login').send({ email: created.body.email, password: 'test-only-1234' });
      expect(login.status).toBe(201);
      return { id: created.body.id as string, token: `Bearer ${login.body.accessToken as string}` };
    }
    const first = await driver('Giao hàng A');
    const second = await driver('Giao hàng B');
    driverId = first.id; driverToken = first.token; otherDriverId = second.id; otherDriverToken = second.token;
    const suffix = randomUUID().slice(0, 8);
    const slug = `delivery-${suffix}`;
    await products.create({ code: `DL-${suffix}`, slug, name: 'Sản phẩm giao', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock: 1, variants: [] });
    const order = await request(server).post('/api/v1/orders').set('Authorization', customerToken).send({
      shippingAddress: { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
        district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' },
      items: [{ productSlug: slug, quantity: 1 }], paymentMethod: 'COD', carrierCode: 'STANDARD',
    });
    expect(order.status).toBe(201);
    code = order.body.orderCode as string;
    for (const status of ['CONFIRMED', 'PACKAGING']) {
      const res = await request(server).patch(`/api/v1/orders/${code}/status`).set('Authorization', adminToken).send({ status });
      expect(res.status).toBe(200);
    }
  });

  afterAll(async () => { await app?.close(); });

  it('limits assignments and order details to the selected driver', async () => {
    const server = app.getHttpServer();
    expect((await request(server).post('/api/v1/auth/delivery-staff').set('Authorization', customerToken)
      .send({ fullName: 'X', email: 'x@example.invalid', password: 'test-only-1234' })).status).toBe(403);
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/assign`).set('Authorization', customerToken)
      .send({ driverId })).status).toBe(403);
    expect((await request(server).get('/api/v1/delivery/orders').set('Authorization', customerToken)).status).toBe(403);
    expect((await request(server).get('/api/v1/delivery/dispatch').set('Authorization', customerToken)).status).toBe(403);
    const assigned = await request(server).patch(`/api/v1/delivery/orders/${code}/assign`)
      .set('Authorization', adminToken).send({ driverId });
    expect(assigned.status).toBe(200);
    expect(assigned.body.deliveryAssignedTo.driverId).toBe(driverId);
    const board = await request(server).get('/api/v1/delivery/dispatch').set('Authorization', adminToken);
    expect(board.body.items.some((order: { orderCode: string }) => order.orderCode === code)).toBe(true);
    expect((await request(server).get('/api/v1/delivery/dispatch').set('Authorization', driverToken)).status).toBe(403);
    expect((await request(server).patch(`/api/v1/orders/${code}/status`)
      .set('Authorization', adminToken).send({ status: 'SHIPPING', trackingNumber: 'BYPASS-001' })).status).toBe(409);
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/assign`)
      .set('Authorization', adminToken).send({ driverId })).status).toBe(200);
    const mine = await request(server).get('/api/v1/delivery/orders').set('Authorization', driverToken);
    expect(mine.body.items.some((order: { orderCode: string }) => order.orderCode === code)).toBe(true);
    const other = await request(server).get('/api/v1/delivery/orders').set('Authorization', otherDriverToken);
    expect(other.body.items.some((order: { orderCode: string }) => order.orderCode === code)).toBe(false);
    expect((await request(server).get(`/api/v1/orders/${code}`).set('Authorization', otherDriverToken)).status).toBe(404);
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/action`).set('Authorization', otherDriverToken)
      .send({ action: 'PICK_UP' })).status).toBe(404);
  });

  it('records one pickup, delivery, and COD collection without giving driver remittance rights', async () => {
    const server = app.getHttpServer();
    const action = () => request(server).patch(`/api/v1/delivery/orders/${code}/action`)
      .set('Authorization', driverToken).send({ action: 'PICK_UP' });
    const pickups = await Promise.all([action(), action()]);
    expect(pickups.map((result) => result.status).sort()).toEqual([200, 409]);
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/action`)
      .set('Authorization', driverToken).send({ action: 'DELIVERY_FAILED', reason: 'x' })).status).toBe(400);
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/action`)
      .set('Authorization', driverToken).send({ action: 'DELIVERED', receivedBy: 'Người nhận' })).status).toBe(409);
    const due = pickups.find((result) => result.status === 200)?.body.codAmountVnd as number;
    const delivered = await request(server).patch(`/api/v1/delivery/orders/${code}/action`)
      .set('Authorization', driverToken).send({ action: 'DELIVERED', receivedBy: 'Người nhận', codCollectedVnd: due });
    expect(delivered.status).toBe(200);
    expect(delivered.body).toMatchObject({ status: 'DELIVERED', codStatus: 'COLLECTED_BY_CARRIER' });
    await request(server).post('/api/v1/nosql-lab/orders/track/request')
      .send({ orderCode: code, email: customerEmail });
    const otp = app.get(ProviderEmailTransport).testOutbox.at(-1)!.text.match(/:\s*([0-9]{6})\./)?.[1];
    const lookup = await request(server).post('/api/v1/nosql-lab/orders/track/verify')
      .send({ orderCode: code, email: customerEmail, otp });
    const tracking = await request(server).get(`/api/v1/nosql-lab/orders/track/${code}`)
      .set('x-order-lookup-token', lookup.body.token as string);
    expect(tracking.status).toBe(200);
    expect(tracking.body.shipping.trackingEvents.map((event: { status: string }) => event.status))
      .toEqual(expect.arrayContaining(['SHIPPING', 'DELIVERED']));
    expect((await request(server).patch(`/api/v1/delivery/orders/${code}/action`)
      .set('Authorization', driverToken).send({ action: 'DELIVERED', receivedBy: 'Người nhận', codCollectedVnd: due })).status).toBe(409);
    expect((await request(server).patch(`/api/v1/orders/${code}/cod-status`)
      .set('Authorization', driverToken).send({ status: 'REMITTED_TO_SHOP' })).status).toBe(403);
  });

  it('allows reassignment before pickup and records a failed attempt with reason', async () => {
    const server = app.getHttpServer();
    const suffix = randomUUID().slice(0, 8);
    const slug = `delivery-${suffix}`;
    await products.create({ code: `DL-${suffix}`, slug, name: 'Đơn giao lại', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock: 1, variants: [] });
    const created = await request(server).post('/api/v1/orders').set('Authorization', customerToken).send({
      shippingAddress: { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
        district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' },
      items: [{ productSlug: slug, quantity: 1 }], paymentMethod: 'COD', carrierCode: 'STANDARD',
    });
    expect(created.status).toBe(201);
    const nextCode = created.body.orderCode as string;
    for (const status of ['CONFIRMED', 'PACKAGING']) {
      expect((await request(server).patch(`/api/v1/orders/${nextCode}/status`)
        .set('Authorization', adminToken).send({ status })).status).toBe(200);
    }
    for (const id of [driverId, otherDriverId]) {
      expect((await request(server).patch(`/api/v1/delivery/orders/${nextCode}/assign`)
        .set('Authorization', adminToken).send({ driverId: id })).status).toBe(200);
    }
    expect((await request(server).patch(`/api/v1/delivery/orders/${nextCode}/action`)
      .set('Authorization', driverToken).send({ action: 'PICK_UP' })).status).toBe(404);
    expect((await request(server).patch(`/api/v1/delivery/orders/${nextCode}/action`)
      .set('Authorization', otherDriverToken).send({ action: 'PICK_UP' })).status).toBe(200);
    expect((await request(server).patch(`/api/v1/delivery/orders/${nextCode}/assign`)
      .set('Authorization', adminToken).send({ driverId })).status).toBe(409);
    const failed = await request(server).patch(`/api/v1/delivery/orders/${nextCode}/action`)
      .set('Authorization', otherDriverToken).send({ action: 'DELIVERY_FAILED', reason: 'Không liên lạc được với khách' });
    expect(failed.status).toBe(200);
    expect(failed.body).toMatchObject({ status: 'DELIVERY_FAILED',
      shipping: { lastDeliveryFailureReason: 'Không liên lạc được với khách' } });
    expect((await request(server).patch(`/api/v1/orders/${nextCode}/status`)
      .set('Authorization', adminToken).send({ status: 'SHIPPING', redeliveryCustomerConfirmed: true,
        redeliveryScheduledFor: new Date(Date.now() + 86_400_000).toISOString(), redeliveryFeeVnd: 0 })).status).toBe(200);
    const detail = await request(server).get(`/api/v1/orders/${nextCode}`).set('Authorization', adminToken);
    expect((await request(server).patch(`/api/v1/delivery/orders/${nextCode}/action`)
      .set('Authorization', otherDriverToken).send({ action: 'DELIVERED', receivedBy: 'Người nhận',
        codCollectedVnd: detail.body.codAmountVnd })).status).toBe(200);
  });
});
