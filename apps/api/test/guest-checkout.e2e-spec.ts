import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { ProviderEmailTransport } from '../src/modules/notifications/email.service.js';

let app: INestApplication;
beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = configureApiApp(moduleRef.createNestApplication());
  await app.init();
});
afterEach(async () => { if (app) await app.close(); });

it('verifies a guest email, creates one COD order, and rejects an unverified or altered cart', async () => {
  const server = request(app.getHttpServer());
  const guest = await server.post('/api/v1/carts/guest-session');
  const guestSessionId = guest.body.sessionId as string;
  const cookie = (guest.headers['set-cookie']?.[0] as string).split(';')[0];
  const email = `guest-${Date.now()}@example.invalid`;
  const address = { recipientName: 'Khách thử', phone: '0909888777', street: '24 Trần Phú',
    ward: 'Phường 3', district: 'Đà Lạt', city: 'Lâm Đồng' };
  const added = await server.post(`/api/v1/carts/guest/${guestSessionId}/items`).set('Cookie', cookie)
    .send({ productSlug: 'len-milk-cotton-125g', quantity: 1 });
  expect(added.status).toBe(201);
  const item = added.body.items[0] as { productSlug: string; variantSku: string; quantity: number };
  const body = { guestSessionId, paymentMethod: 'COD', shippingAddress: address,
    items: [{ productSlug: item.productSlug, variantSku: item.variantSku, quantity: 1 }] };

  expect((await server.post('/api/v1/orders/guest/checkout').set('Cookie', cookie).send(body)).status).toBe(401);
  expect((await server.post('/api/v1/orders/guest/email/request').send({ guestSessionId, email })).status).toBe(401);
  const requested = await server.post('/api/v1/orders/guest/email/request').set('Cookie', cookie)
    .send({ guestSessionId, email });
  expect(requested.status).toBe(201);
  const otp = app.get(ProviderEmailTransport).testOutbox.at(-1)!.text.match(/:\s*([0-9]{6})\./)?.[1];
  expect(otp).toMatch(/^\d{6}$/);
  const challengeId = requested.body.challengeId as string;
  expect((await server.post('/api/v1/orders/guest/email/verify').set('Cookie', cookie)
    .send({ guestSessionId, email, challengeId, otp: otp === '000000' ? '111111' : '000000' })).status).toBe(401);
  const verified = await server.post('/api/v1/orders/guest/email/verify').set('Cookie', cookie)
    .send({ guestSessionId, email, challengeId, otp });
  expect(verified.status).toBe(201);
  const token = verified.body.token as string;
  expect((await server.post('/api/v1/orders/guest/preview').set('Cookie', cookie).send(body)).status).toBe(201);
  const key = randomUUID();
  const placed = await server.post('/api/v1/orders/guest/checkout').set('Cookie', cookie)
    .set('x-guest-checkout-token', token).set('Idempotency-Key', key).send(body);
  expect(placed.status).toBe(201);
  expect(placed.body.customerEmail).toBe(email);
  expect(placed.body.userId).toBeUndefined();
  expect(placed.body.guestSessionId).toBeUndefined();
  const repeated = await server.post('/api/v1/orders/guest/checkout').set('Cookie', cookie)
    .set('x-guest-checkout-token', token).set('Idempotency-Key', key).send(body);
  expect(repeated.body.orderCode).toBe(placed.body.orderCode);
  expect((await server.post('/api/v1/orders/guest/checkout').set('Cookie', cookie)
    .set('x-guest-checkout-token', token).set('Idempotency-Key', key)
    .send({ ...body, items: [{ ...body.items[0], quantity: 2 }] })).status).toBe(409);

  const login = await server.post('/api/v1/auth/login')
    .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
  const auth = `Bearer ${login.body.accessToken}`;
  const status = (value: string, extra: object = {}) => server.patch(`/api/v1/orders/${placed.body.orderCode}/status`)
    .set('Authorization', auth).send({ status: value, ...extra });
  expect((await status('CONFIRMED')).status).toBe(200);
  expect((await status('PACKAGING')).status).toBe(200);
  expect((await status('SHIPPING', { trackingNumber: 'ML-LOCAL-TEST' })).status).toBe(200);
  for (let retry = 0; retry < 2; retry++) {
    expect((await status('DELIVERY_FAILED', { deliveryFailureReason: 'Khách chưa thể nhận hàng' })).status).toBe(200);
    expect((await status('SHIPPING', { trackingNumber: 'ML-LOCAL-TEST' })).status).toBe(409);
    expect((await status('SHIPPING', { trackingNumber: 'ML-LOCAL-TEST',
      redeliveryScheduledFor: new Date(Date.now() + 86_400_000).toISOString(),
      redeliveryCustomerConfirmed: true, redeliveryFeeVnd: 0 })).status).toBe(200);
  }
  expect((await status('DELIVERY_FAILED', { deliveryFailureReason: 'Khách chưa thể nhận hàng' })).status).toBe(200);
  expect((await status('SHIPPING', { trackingNumber: 'ML-LOCAL-TEST',
    redeliveryScheduledFor: new Date(Date.now() + 86_400_000).toISOString(),
    redeliveryCustomerConfirmed: true, redeliveryFeeVnd: 0 })).status).toBe(409);
});
