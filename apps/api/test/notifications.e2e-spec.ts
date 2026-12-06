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
import { EmailLog } from '../src/modules/notifications/email-log.schema.js';
import { EmailService, ProviderEmailTransport } from '../src/modules/notifications/email.service.js';
import { Product } from '../src/modules/products/product.schema.js';

describe('Transactional email outbox on handmade_test', () => {
  let app: INestApplication;
  let logs: Model<EmailLog>;
  let products: Model<Product>;
  let transport: ProviderEmailTransport;
  let email: string;
  let token: string;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    logs = app.get<Model<EmailLog>>(getModelToken(EmailLog.name));
    products = app.get<Model<Product>>(getModelToken(Product.name));
    transport = app.get(ProviderEmailTransport);
    await Promise.all([logs.init(), products.init()]);
    email = `mail-${randomUUID()}@example.invalid`;
    const registered = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người mua', email, password: 'test-only-1234',
    });
    expect(registered.status).toBe(201);
    token = `Bearer ${registered.body.accessToken as string}`;
  });
  afterEach(async () => { vi.restoreAllMocks(); await app.close(); });

  async function checkout() {
    const suffix = randomUUID().slice(0, 8);
    const slug = `mail-${suffix}`;
    await products.create({ code: `EM-${suffix}`, slug, name: 'Len gửi email', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 68000, stock: 2, variants: [] });
    return request(app.getHttpServer()).post('/api/v1/orders').set('Authorization', token).send({
      paymentMethod: 'COD', shippingAddress: { recipientName: 'Người mua', phone: '0901234567', street: '12 Test',
        district: 'Quận 1', ward: 'Phường Bến Nghé', city: 'TP. Hồ Chí Minh' },
      items: [{ productSlug: slug, quantity: 1 }],
    });
  }

  it('records and sends verification, reset, order and shipping events', async () => {
    expect(await logs.findOne({ to: email, kind: 'verify-email' }).lean()).toMatchObject({ status: 'SENT', attempts: 1 });
    expect(transport.testOutbox.some((message) => message.to === email && message.subject.includes('Xác minh'))).toBe(true);
    expect((await request(app.getHttpServer()).post('/api/v1/auth/forgot-password').send({ email })).status).toBe(201);
    expect((await logs.findOne({ to: email, kind: 'reset-password' }).lean())?.status).toBe('SENT');
    const order = await checkout();
    expect(order.status).toBe(201);
    expect((await logs.findOne({ to: email, kind: 'order-confirmation' }).lean())?.status).toBe('SENT');
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    const code = order.body.orderCode as string;
    const update = (status: string, extra: object = {}) => request(app.getHttpServer())
      .patch(`/api/v1/orders/${code}/status`).set('Authorization', `Bearer ${admin.body.accessToken as string}`)
      .send({ status, ...extra });
    await update('CONFIRMED');
    await update('PACKAGING');
    expect((await update('SHIPPING', { trackingNumber: 'MAIL-TRACK-01' })).status).toBe(200);
    expect((await logs.findOne({ to: email, kind: 'shipping-update' }).lean())?.status).toBe('SENT');
  });

  it('keeps checkout successful when transport fails and retries the durable failed log', async () => {
    const originalSend = transport.send.bind(transport);
    vi.spyOn(transport, 'send').mockRejectedValueOnce(new Error('SMTP down'));
    const order = await checkout();
    expect(order.status).toBe(201);
    const failed = await logs.findOne({ to: email, kind: 'order-confirmation' }).lean();
    expect(failed).toMatchObject({ status: 'FAILED', attempts: 1, lastError: 'SMTP down' });
    expect(failed?.encryptedPayload).not.toContain('Người mua');
    await logs.updateOne({ _id: failed?._id }, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } });
    vi.spyOn(transport, 'send').mockImplementation(originalSend);
    expect(await app.get(EmailService).retryPending()).toBeGreaterThanOrEqual(1);
    expect(await logs.findById(failed?._id).lean()).toMatchObject({ status: 'SENT', attempts: 2 });
  });
});
