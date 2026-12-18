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
import { CustomRequest } from '../src/modules/craft/custom-request.schema.js';

describe('Custom requests and versioned quotes', () => {
  let app: INestApplication;
  let customer: string;
  let other: string;
  let admin: string;
  let requests: Model<CustomRequest>;
  const input = { productType: 'Túi len đeo vai', size: '25 × 20 cm', colors: ['Kem', 'Nâu'],
    quantity: 1, note: 'Có lớp lót vải' };
  const quote = { scope: 'Túi len đan tay 25 × 20 cm có lớp lót', materialsVnd: 100000,
    laborVnd: 150000, goodsVnd: 300000, shippingFeeVnd: 30000,
    validUntil: new Date(Date.now() + 86_400_000).toISOString(),
    estimatedCompletionDate: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    includedRevisions: 1 };

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    requests = app.get<Model<CustomRequest>>(getModelToken(CustomRequest.name));
    async function register() {
      const response = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
        fullName: 'Khách thử', email: `craft-${randomUUID()}@example.invalid`, password: 'test-only-1234',
      });
      expect(response.status).toBe(201);
      return `Bearer ${response.body.accessToken as string}`;
    }
    customer = await register(); other = await register();
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    expect(login.status).toBe(201);
    admin = `Bearer ${login.body.accessToken as string}`;
  });
  afterEach(async () => { await app.close(); });

  it('requires a customer and keeps another customer out', async () => {
    expect((await request(app.getHttpServer()).post('/api/v1/craft-requests').send(input)).status).toBe(401);
    const created = await request(app.getHttpServer()).post('/api/v1/craft-requests').set('Authorization', customer).send(input);
    expect(created.status).toBe(201);
    const id = created.body._id as string;
    expect((await request(app.getHttpServer()).get(`/api/v1/craft-requests/${id}`).set('Authorization', other)).status).toBe(404);
    expect((await request(app.getHttpServer()).post(`/api/v1/craft-requests/${id}/quote`).set('Authorization', customer).send(quote)).status).toBe(403);
  });

  it('calculates 50 percent on total and rejects stale or expired quotes', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/craft-requests').set('Authorization', customer).send(input);
    const id = created.body._id as string;
    const path = `/api/v1/craft-requests/${id}`;
    const first = await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin).send(quote);
    expect(first.status).toBe(201);
    expect(first.body.quotes[0]).toMatchObject({ version: 1, totalVnd: 330000, depositVnd: 165000, balanceVnd: 165000 });
    const second = await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin)
      .send({ ...quote, goodsVnd: 400000 });
    expect(second.status).toBe(201);
    expect((await request(app.getHttpServer()).post(`${path}/accept`).set('Authorization', customer).send({ version: 1 })).status).toBe(409);
    expect((await request(app.getHttpServer()).post(`${path}/accept`).set('Authorization', other).send({ version: 2 })).status).toBe(404);
    const accepted = await request(app.getHttpServer()).post(`${path}/accept`).set('Authorization', customer).send({ version: 2 });
    expect(accepted.status).toBe(201);
    expect(accepted.body).toMatchObject({ status: 'DEPOSIT_PENDING', acceptedQuoteVersion: 2, verifiedPaidVnd: 0 });
    expect((await request(app.getHttpServer()).post(`${path}/accept`).set('Authorization', customer).send({ version: 2 })).status).toBe(409);
    expect((await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin)
      .send({ ...quote, validUntil: new Date(Date.now() - 1000).toISOString() })).status).toBe(400);
  });

  it('allows customer to cancel an unpaid request once', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/craft-requests').set('Authorization', customer).send(input);
    const path = `/api/v1/craft-requests/${created.body._id as string}/cancel`;
    expect((await request(app.getHttpServer()).post(path).set('Authorization', other)).status).toBe(404);
    const cancelled = await request(app.getHttpServer()).post(path).set('Authorization', customer);
    expect(cancelled.status).toBe(201);
    expect(cancelled.body.status).toBe('CANCELLED');
    expect((await request(app.getHttpServer()).post(path).set('Authorization', customer)).status).toBe(409);
  });

  it('expires a quote and allows a new version while preserving the old one', async () => {
    const created = await request(app.getHttpServer()).post('/api/v1/craft-requests').set('Authorization', customer).send(input);
    const id = created.body._id as string;
    const path = `/api/v1/craft-requests/${id}`;
    expect((await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin).send(quote)).status).toBe(201);
    await requests.updateOne({ _id: id }, { $set: { quoteExpiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app.getHttpServer()).get(path).set('Authorization', customer);
    expect(expired.body.status).toBe('EXPIRED');
    expect((await request(app.getHttpServer()).post(`${path}/accept`).set('Authorization', customer).send({ version: 1 })).status).toBe(409);
    const next = await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin).send(quote);
    expect(next.status).toBe(201);
    expect(next.body.quotes.map((item: { version: number }) => item.version)).toEqual([1, 2]);
    const rejected = await request(app.getHttpServer()).post(`${path}/reject`).set('Authorization', admin)
      .send({ reason: 'Nguyên liệu hiện không còn phù hợp với yêu cầu' });
    expect(rejected.status).toBe(201);
    expect(rejected.body.status).toBe('REJECTED');
    expect((await request(app.getHttpServer()).post(`${path}/quote`).set('Authorization', admin).send(quote)).status).toBe(409);
  });
});
