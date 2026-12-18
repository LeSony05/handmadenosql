import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { AuthMailService } from '../src/modules/auth/auth-mail.service.js';
import { User } from '../src/modules/auth/user.schema.js';
import { ProviderEmailTransport } from '../src/modules/notifications/email.service.js';

describe('Phase 2 auth and RBAC on isolated MongoDB', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterEach(async () => { vi.unstubAllEnvs(); if (app) await app.close(); });

  async function register(role: 'customer' | 'artisan' = 'customer') {
    const server = request(app.getHttpServer());
    const email = `${role}-${randomUUID()}@example.invalid`;
    const body = { fullName: 'Người kiểm thử', email, password: 'password123' };
    const response = role === 'customer'
      ? await server.post('/api/v1/auth/register').send(body)
      : await server.post('/api/v1/auth/artisans').set('Authorization', await adminToken()).send(body);
    expect(response.status).toBe(201);
    if (role === 'artisan') {
      const login = await server.post('/api/v1/auth/login').send(body);
      return { email, session: login.body as { accessToken: string; refreshToken: string; user: { id: string } } };
    }
    return { email, session: response.body as { accessToken: string; refreshToken: string; user: { id: string } } };
  }

  async function adminToken() {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    expect(login.status).toBe(201);
    return `Bearer ${login.body.accessToken as string}`;
  }

  it('rotates refresh, rejects reuse, and revokes access on logout and password change', async () => {
    const server = request(app.getHttpServer());
    const { email, session } = await register();
    const first = await server.post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken });
    expect(first.status).toBe(201);
    expect(first.body.refreshToken).not.toBe(session.refreshToken);
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${session.accessToken}`)).status).toBe(401);
    expect((await server.post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken })).status).toBe(401);
    expect((await server.post('/api/v1/auth/refresh').send({ refreshToken: first.body.refreshToken })).status).toBe(401);
    const login = await server.post('/api/v1/auth/login').send({ email, password: 'password123' });
    expect(login.status).toBe(201);
    const changed = await server.post('/api/v1/auth/change-password').set('Authorization', `Bearer ${login.body.accessToken as string}`)
      .send({ currentPassword: 'password123', newPassword: 'newpassword123' });
    expect(changed.status).toBe(201);
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${login.body.accessToken as string}`)).status).toBe(401);
    const newLogin = await server.post('/api/v1/auth/login').send({ email, password: 'newpassword123' });
    expect(newLogin.status).toBe(201);
    expect((await server.post('/api/v1/auth/logout').send({ refreshToken: newLogin.body.refreshToken })).status).toBe(201);
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${newLogin.body.accessToken as string}`)).status).toBe(401);
  });

  it('verifies and resets with one-use expiring tokens without exposing account existence', async () => {
    const server = request(app.getHttpServer());
    const { email, session } = await register();
    const mail = app.get(AuthMailService);
    const verifyToken = new URL(mail.testOutbox.at(-1)!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    expect((await server.post('/api/v1/auth/verify-email').send({ token: verifyToken })).status).toBe(201);
    expect((await server.post('/api/v1/auth/verify-email').send({ token: verifyToken })).status).toBe(400);
    const first = await server.post('/api/v1/auth/forgot-password').send({ email });
    const absent = await server.post('/api/v1/auth/forgot-password').send({ email: `absent-${randomUUID()}@example.invalid` });
    expect(first.body).toEqual(absent.body);
    const resetToken = new URL(mail.testOutbox.at(-1)!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    expect((await server.post('/api/v1/auth/reset-password').send({ token: resetToken, newPassword: 'newpassword123' })).status).toBe(201);
    expect((await server.post('/api/v1/auth/reset-password').send({ token: resetToken, newPassword: 'newpassword123' })).status).toBe(400);
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${session.accessToken}`)).status).toBe(401);
    await server.post('/api/v1/auth/forgot-password').send({ email });
    const expiredToken = new URL(mail.testOutbox.at(-1)!.text.match(/https?:\S+/)![0]).searchParams.get('token')!;
    await app.get<Model<User>>(getModelToken(User.name)).updateOne({ email }, { $set: { passwordResetExpiresAt: new Date(Date.now() - 1000) } });
    expect((await server.post('/api/v1/auth/reset-password').send({ token: expiredToken, newPassword: 'anotherpassword123' })).status).toBe(400);
  });

  it('returns 429 with Retry-After after repeated invalid logins', async () => {
    const server = request(app.getHttpServer());
    const email = `unknown-${randomUUID()}@example.invalid`;
    for (let attempt = 0; attempt < 5; attempt++) {
      expect((await server.post('/api/v1/auth/login').send({ email, password: 'wrong-password' })).status).toBe(401);
    }
    const blocked = await server.post('/api/v1/auth/login').send({ email, password: 'wrong-password' });
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('requires a one-use second factor for staff login when enabled', async () => {
    vi.stubEnv('REQUIRE_STAFF_MFA', 'true');
    const server = request(app.getHttpServer());
    const login = await server.post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    expect(login.status).toBe(201);
    expect(login.body).toMatchObject({ mfaRequired: true });
    expect(login.body.accessToken).toBeUndefined();
    const code = app.get(ProviderEmailTransport).testOutbox.at(-1)!.text.match(/:\s*([0-9]{6})\./)?.[1];
    const path = '/api/v1/auth/login/mfa';
    expect((await server.post(path).send({ challengeId: login.body.challengeId,
      code: code === '000000' ? '000001' : '000000' })).status).toBe(401);
    const verified = await server.post(path).send({ challengeId: login.body.challengeId, code });
    expect(verified.status).toBe(201);
    expect(verified.body.accessToken).toEqual(expect.any(String));
    expect((await server.post(path).send({ challengeId: login.body.challengeId, code })).status).toBe(401);
  });

  it('signs customers in with a one-use email code and keeps staff on password login', async () => {
    const server = request(app.getHttpServer());
    const customer = await register();
    const outbox = app.get(ProviderEmailTransport).testOutbox;
    const before = outbox.length;
    const requested = await server.post('/api/v1/auth/login/email/request').send({ email: customer.email });
    expect(requested.status).toBe(201);
    expect(requested.body.challengeId).toEqual(expect.any(String));
    expect(outbox.length).toBe(before + 1);
    const code = outbox.at(-1)!.text.match(/Mã đăng nhập của bạn: (\d{6})/)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    const verifyPath = '/api/v1/auth/login/email/verify';
    const payload = { email: customer.email, challengeId: requested.body.challengeId, code };
    expect((await server.post(verifyPath).send({ ...payload, code: code === '000000' ? '000001' : '000000' })).status).toBe(401);
    const verified = await server.post(verifyPath).send(payload);
    expect(verified.status).toBe(201);
    expect(verified.body.user).toMatchObject({ role: 'customer', emailVerified: true });
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${verified.body.accessToken}`)).status).toBe(200);
    expect((await server.post(verifyPath).send(payload)).status).toBe(401);

    const admin = await adminToken();
    const staffEmail = `staff-${randomUUID()}@example.invalid`;
    expect((await server.post('/api/v1/auth/order-staff').set('Authorization', admin)
      .send({ fullName: 'Nhân viên đơn hàng', email: staffEmail, password: 'password123' })).status).toBe(201);
    const staffOutboxSize = outbox.length;
    const staffRequest = await server.post('/api/v1/auth/login/email/request').send({ email: staffEmail });
    expect(staffRequest.status).toBe(201);
    expect(outbox.length).toBe(staffOutboxSize);
    expect((await server.post(verifyPath).send({ email: staffEmail,
      challengeId: staffRequest.body.challengeId, code: '123456' })).status).toBe(401);
  });

  it('applies role matrix to sensitive routes and derives the activity actor from JWT', async () => {
    const server = request(app.getHttpServer());
    const customer = await register();
    const artisan = await register('artisan');
    const admin = await adminToken();
    const sensitive: Array<[string, string, Record<string, unknown>?]> = [
      ['get', '/api/v1/nosql-lab/overview'], ['get', '/api/v1/nosql-lab/dashboard'],
      ['post', '/api/v1/nosql-lab/leaderboard/bump', { productSlug: 'missing' }],
      ['get', '/api/v1/auth/users'], ['get', '/api/v1/nosql-lab/users'],
      ['post', '/api/v1/products', {}], ['post', '/api/v1/categories', {}],
      ['post', '/api/v1/vouchers', {}], ['get', '/api/v1/orders/analytics'],
      ['post', '/api/v1/reviews/sync-ratings'], ['delete', '/api/v1/nosql-lab/redis/cache'],
      ['patch', '/api/v1/products/missing', {}], ['delete', '/api/v1/products/missing'],
      ['patch', '/api/v1/categories/missing/template', {}], ['delete', '/api/v1/categories/missing'],
      ['patch', '/api/v1/vouchers/missing/toggle'], ['delete', '/api/v1/vouchers/missing'],
      ['post', '/api/v1/auth/artisans', {}], ['post', '/api/v1/nosql-lab/flash-sale/reset', {}],
      ['patch', '/api/v1/nosql-lab/users/missing/role', {}],
      ['patch', '/api/v1/orders/missing/status', {}], ['patch', '/api/v1/orders/missing/crafting-progress', {}],
      ['patch', '/api/v1/reviews/missing/reply', {}],
    ];
    for (const [method, path, body] of sensitive) {
      const anonymous = await (server as unknown as Record<string, (path: string) => request.Test>)[method]!(path).send(body);
      expect(anonymous.status, `${method} ${path} anonymous`).toBe(401);
      for (const token of [customer.session.accessToken, artisan.session.accessToken]) {
        if (token === artisan.session.accessToken && path.startsWith('/api/v1/orders/missing/')) continue;
        const denied = await (server as unknown as Record<string, (path: string) => request.Test>)[method]!(path)
          .set('Authorization', `Bearer ${token}`).send(body);
        expect(denied.status, `${method} ${path} forbidden`).toBe(403);
      }
    }
    expect((await server.get('/api/v1/nosql-lab/dashboard').set('Authorization', admin)).status).toBe(200);
    const otherActivity = await server.get('/api/v1/activity').set('Authorization', `Bearer ${customer.session.accessToken}`)
      .query({ actorId: artisan.session.user.id });
    expect(otherActivity.status).toBe(403);
    const activity = await server.post('/api/v1/activity').set('Authorization', `Bearer ${customer.session.accessToken}`)
      .send({ actorId: artisan.session.user.id, actionType: 'VIEW_PRODUCT', productSlug: 'len-milk-cotton-125g' });
    expect(activity.status).toBe(201);
    expect(activity.body.actorId).toBe(customer.session.user.id);
  });

  it('revokes sessions on role change and separates order staff from financial authority', async () => {
    const server = request(app.getHttpServer());
    const customer = await register();
    const owner = await adminToken();
    const newStaff = await server.post('/api/v1/auth/order-staff').set('Authorization', owner)
      .send({ fullName: 'Nhân viên thử nghiệm', email: `staff-${randomUUID()}@example.invalid`, password: 'password123' });
    expect(newStaff.status).toBe(201);
    expect(newStaff.body.role).toBe('order_staff');
    const rolePath = `/api/v1/nosql-lab/users/${customer.session.user.id}/role`;
    expect((await server.patch(rolePath).set('Authorization', owner)
      .send({ role: 'order_staff' })).status).toBe(200);
    expect((await server.get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${customer.session.accessToken}`)).status).toBe(401);
    const orderStaff = await server.post('/api/v1/auth/login')
      .send({ email: customer.email, password: 'password123' });
    const staffToken = `Bearer ${orderStaff.body.accessToken as string}`;
    expect((await server.post('/api/v1/auth/order-staff').set('Authorization', staffToken)
      .send({ fullName: 'Không hợp lệ', email: `denied-${randomUUID()}@example.invalid`, password: 'password123' })).status).toBe(403);
    expect((await server.get('/api/v1/orders').set('Authorization', staffToken)).status).toBe(200);
    expect((await server.get('/api/v1/delivery/dispatch').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.get('/api/v1/craft-requests').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.get('/api/v1/returns').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.get('/api/v1/support/tickets').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.post('/api/v1/orders/unknown/shipment').set('Authorization', staffToken).send({})).status).toBe(403);
    expect((await server.patch('/api/v1/orders/unknown/status').set('Authorization', staffToken)
      .send({ status: 'CANCELLED' })).status).toBe(403);
    expect((await server.patch('/api/v1/orders/unknown/status').set('Authorization', staffToken)
      .send({ status: 'RETURNED' })).status).toBe(403);
    expect((await server.patch('/api/v1/orders/unknown/status').set('Authorization', staffToken)
      .send({ status: 'SHIPPING', redeliveryFeeVnd: 100000 })).status).toBe(403);
    expect((await server.patch('/api/v1/orders/unknown/status').set('Authorization', staffToken)
      .send({ status: 'CONFIRMED' })).status).toBe(404);
    expect((await server.get('/api/v1/orders/analytics').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.patch('/api/v1/orders/unknown/cod-status').set('Authorization', staffToken)
      .send({ status: 'REMITTED_TO_SHOP' })).status).toBe(403);
    expect((await server.patch('/api/v1/returns/unknown/review').set('Authorization', staffToken)
      .send({ status: 'REFUNDED' })).status).toBe(403);
    const db = app.get<Connection>(getConnectionToken());
    const audit = await db.collection('business_audit').findOne({ action: 'USER_ROLE_CHANGED', targetId: customer.session.user.id });
    expect(audit).toMatchObject({ actorId: expect.any(String), before: { role: 'customer' }, after: { role: 'order_staff' } });
    expect((await server.get('/api/v1/audit').set('Authorization', staffToken)).status).toBe(403);
    expect((await server.get('/api/v1/audit?action=USER_ROLE_CHANGED').set('Authorization', owner)).body.items)
      .toEqual(expect.arrayContaining([expect.objectContaining({ targetId: customer.session.user.id })]));
    expect((await server.patch(rolePath).set('Authorization', owner)
      .send({ role: 'owner' })).status).toBe(400);
    expect((await server.patch(rolePath).set('Authorization', staffToken)
      .send({ role: 'owner' })).status).toBe(403);
  });

  it('requires a reason and writes price and stock changes with audit and movement', async () => {
    const server = request(app.getHttpServer());
    const owner = await adminToken();
    const path = '/api/v1/products/len-milk-cotton-125g';
    const before = await server.get(path).set('Authorization', owner);
    expect(before.status).toBe(200);
    const input = { priceVnd: before.body.priceVnd + 1000, stock: before.body.stock - 1,
      expectedUpdatedAt: before.body.updatedAt };
    expect((await server.patch(path).set('Authorization', owner).send(input)).status).toBe(400);
    const changed = await server.patch(path).set('Authorization', owner)
      .send({ ...input, changeReason: 'Kiểm kê phát hiện thiếu một cuộn len' });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const db = app.get<Connection>(getConnectionToken());
    expect(await db.collection('stock_movements').findOne({ productSlug: before.body.slug,
      type: 'ADJUSTMENT', quantityDelta: -1 })).toMatchObject({ reason: 'Kiểm kê phát hiện thiếu một cuộn len' });
    expect(await db.collection('business_audit').findOne({ action: 'PRODUCT_UPDATED',
      targetId: before.body.id, 'after.priceVnd': before.body.priceVnd + 1000 })).toMatchObject({
      before: { priceVnd: before.body.priceVnd, stock: before.body.stock },
      after: { priceVnd: before.body.priceVnd + 1000, stock: before.body.stock - 1 },
    });
  });

  it('rejects blocked accounts, enforces CORS whitelist, and sends security headers', async () => {
    const server = request(app.getHttpServer());
    const { email, session } = await register();
    await app.get<Model<User>>(getModelToken(User.name)).updateOne({ email }, { $set: { status: 'blocked' } });
    expect((await server.get('/api/v1/auth/me').set('Authorization', `Bearer ${session.accessToken}`)).status).toBe(401);
    const allowed = await server.options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:3000').set('Access-Control-Request-Method', 'POST');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    const denied = await server.options('/api/v1/auth/login')
      .set('Origin', 'https://malicious.example.invalid').set('Access-Control-Request-Method', 'POST');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
    const response = await server.get('/api/v1/health/live');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });

  it('requires one-use email verification for public order lookup and redacts personal fields', async () => {
    const db = app.get<Connection>(getConnectionToken());
    const code = `SEC-${randomUUID()}`;
    await db.collection('don_hang').insertOne({ orderCode: code, status: 'SHIPPING', paymentMethod: 'COD', totalVnd: 80000,
      customerEmail: 'buyer@example.invalid', shippingAddress: { phone: '0901234567', street: 'Sensitive street', city: 'Hà Nội' },
      items: [{ productName: 'Gấu len', quantity: 1, customOptions: { note: 'secret note' } }],
      statusHistory: [{ status: 'SHIPPING', actor: 'private-actor', note: 'private note' }],
    });
    const server = request(app.getHttpServer());
    expect((await server.get(`/api/v1/nosql-lab/orders/track/${code}`)).status).toBe(401);
    expect((await server.get(`/api/v1/nosql-lab/orders/track/${code}`).query({ phoneLast4: '4567' })).status).toBe(401);
    const requestPath = '/api/v1/nosql-lab/orders/track/request';
    const wrong = await server.post(requestPath).send({ orderCode: code, email: 'other@example.invalid' });
    const right = await server.post(requestPath).send({ orderCode: code, email: 'buyer@example.invalid' });
    expect(wrong.body).toEqual(right.body);
    const email = app.get(ProviderEmailTransport).testOutbox.at(-1)!;
    const otp = email.text.match(/:\s*([0-9]{6})\./)?.[1];
    expect(otp).toMatch(/^[0-9]{6}$/);
    expect((await server.post('/api/v1/nosql-lab/orders/track/verify')
      .send({ orderCode: code, email: 'buyer@example.invalid', otp: otp === '000000' ? '000001' : '000000' })).status).toBe(401);
    const verified = await server.post('/api/v1/nosql-lab/orders/track/verify')
      .send({ orderCode: code, email: 'buyer@example.invalid', otp });
    expect(verified.status).toBe(201);
    expect((await server.post('/api/v1/nosql-lab/orders/track/verify')
      .send({ orderCode: code, email: 'buyer@example.invalid', otp })).status).toBe(401);
    const response = await server.get(`/api/v1/nosql-lab/orders/track/${code}`)
      .set('x-order-lookup-token', verified.body.token as string);
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain('Sensitive street');
    expect(JSON.stringify(response.body)).not.toContain('secret note');
    expect(JSON.stringify(response.body)).not.toContain('private-actor');
  });
});
