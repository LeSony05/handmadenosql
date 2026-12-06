import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { AuthMailService } from '../src/modules/auth/auth-mail.service.js';
import { User } from '../src/modules/auth/user.schema.js';

describe('Phase 2 auth and RBAC on isolated MongoDB', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterEach(async () => { if (app) await app.close(); });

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

  it('requires secondary identity for public order lookup and redacts personal fields', async () => {
    const db = app.get<Connection>(getConnectionToken());
    const code = `SEC-${randomUUID()}`;
    await db.collection('don_hang').insertOne({ orderCode: code, status: 'SHIPPING', paymentMethod: 'COD', totalVnd: 80000,
      customerEmail: 'buyer@example.invalid', shippingAddress: { phone: '0901234567', street: 'Sensitive street', city: 'Hà Nội' },
      items: [{ productName: 'Gấu len', quantity: 1, customOptions: { note: 'secret note' } }],
      statusHistory: [{ status: 'SHIPPING', actor: 'private-actor', note: 'private note' }],
    });
    const server = request(app.getHttpServer());
    expect((await server.get(`/api/v1/nosql-lab/orders/track/${code}`)).status).toBe(400);
    expect((await server.get(`/api/v1/nosql-lab/orders/track/${code}`).query({ phoneLast4: '0000' })).status).toBe(404);
    const response = await server.get(`/api/v1/nosql-lab/orders/track/${code}`).query({ phoneLast4: '4567' });
    expect(response.status).toBe(200);
    expect(JSON.stringify(response.body)).not.toContain('Sensitive street');
    expect(JSON.stringify(response.body)).not.toContain('secret note');
    expect(JSON.stringify(response.body)).not.toContain('private-actor');
  });
});
