import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Model } from 'mongoose';
import request from 'supertest';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Product } from '../src/modules/products/product.schema.js';
import { SupportTicketRecord } from '../src/modules/support/support-ticket.schema.js';

describe('Phase 7 catalog, upload and support on handmade_test', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let tickets: Model<SupportTicketRecord>;
  let adminToken: string;
  let customerToken: string;
  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    tickets = app.get<Model<SupportTicketRecord>>(getModelToken(SupportTicketRecord.name));
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    adminToken = `Bearer ${admin.body.accessToken as string}`;
    const customer = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người mua', email: `phase7-${randomUUID()}@example.invalid`, password: 'test-only-1234',
    });
    customerToken = `Bearer ${customer.body.accessToken as string}`;
  });
  afterEach(async () => { await app.close(); });

  it('accepts real JPEG, PNG and WebP; rejects SVG, fake JPEG and oversized file', async () => {
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const bytes = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#ff0000' } }).toFormat(format).toBuffer();
      const response = await request(app.getHttpServer()).post('/api/v1/uploads/images')
        .set('Authorization', adminToken).field('purpose', 'product').attach('file', bytes, `real.${format === 'jpeg' ? 'jpg' : format}`);
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      expect(response.body).toMatchObject({ width: 20, height: 20, mimeType: `image/${format}` });
      const url = new URL(response.body.url as string);
      expect((await request(app.getHttpServer()).get(url.pathname)).status).toBe(200);
    }
    for (const [bytes, name] of [[Buffer.from('<svg></svg>'), 'evil.svg'], [Buffer.from('not an image'), 'fake.jpg']] as const) {
      const response = await request(app.getHttpServer()).post('/api/v1/uploads/images')
        .set('Authorization', adminToken).field('purpose', 'product').attach('file', bytes, name);
      expect(response.status).toBe(400);
    }
    const tooLarge = await request(app.getHttpServer()).post('/api/v1/uploads/images')
      .set('Authorization', adminToken).field('purpose', 'product').attach('file', Buffer.alloc(5 * 1024 * 1024 + 1), 'large.jpg');
    expect(tooLarge.status).toBeGreaterThanOrEqual(400);
    expect((await request(app.getHttpServer()).post('/api/v1/uploads/images')
      .set('Authorization', customerToken).field('purpose', 'product').attach('file', Buffer.from('abc'), 'x.jpg')).status).toBe(403);
  });

  it('hides archived and discontinued products from catalog and search', async () => {
    const suffix = randomUUID().slice(0, 8);
    for (const status of ['active', 'archived', 'discontinued'] as const) {
      await products.create({ code: `P7-${status}-${suffix}`, slug: `p7-${status}-${suffix}`, name: `Phase7 ${status} ${suffix}`,
        categorySlug: 'len-soi', categoryName: 'Len sợi', priceVnd: 10000, stock: 1, status });
    }
    for (const path of ['/api/v1/products', '/api/v1/products/search']) {
      const response = await request(app.getHttpServer()).get(path).query({ search: suffix });
      expect(response.status).toBe(200);
      expect(response.body.items.map((item: { status: string }) => item.status)).toEqual(['active']);
    }
    expect((await request(app.getHttpServer()).get(`/api/v1/products/p7-discontinued-${suffix}`)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`/api/v1/products/p7-discontinued-${suffix}`).set('Authorization', adminToken)).status).toBe(200);
  });

  it('keeps the historical order snapshot after the product is archived', async () => {
    const suffix = randomUUID().slice(0, 8);
    const slug = `historic-p7-${suffix}`;
    await products.create({ code: `HIST-${suffix}`, slug, name: 'Len của đơn cũ',
      categorySlug: 'len-soi', categoryName: 'Len sợi', priceVnd: 60000, stock: 2, status: 'active' });
    const placed = await request(app.getHttpServer()).post('/api/v1/orders').set('Authorization', customerToken).send({
      items: [{ productSlug: slug, quantity: 1 }], paymentMethod: 'COD',
      shippingAddress: { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
        district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' },
    });
    expect(placed.status).toBe(201);
    const archived = await request(app.getHttpServer()).delete(`/api/v1/products/${slug}`).set('Authorization', adminToken);
    expect(archived.status).toBe(200);
    expect((await request(app.getHttpServer()).get(`/api/v1/products/${slug}`)).status).toBe(404);
    const order = await request(app.getHttpServer()).get(`/api/v1/orders/${placed.body.orderCode as string}`).set('Authorization', customerToken);
    expect(order.status).toBe(200);
    expect(order.body.items[0]).toMatchObject({ productSlug: slug, productName: 'Len của đơn cũ', unitPriceVnd: 60000 });
  });

  it('rate limits contact form and lets admin process tickets', async () => {
    const body = { name: 'Khách thử', email: 'contact@example.invalid', type: 'COMPLAINT',
      subject: 'Chậm giao hàng', message: 'Đơn của tôi giao chậm quá lâu' };
    const created = await request(app.getHttpServer()).post('/api/v1/support/tickets').send(body);
    expect(created.status).toBe(201);
    expect(await tickets.findById(created.body.id)).toMatchObject({ status: 'OPEN', subject: body.subject });
    expect((await request(app.getHttpServer()).get('/api/v1/support/tickets')).status).toBe(401);
    expect((await request(app.getHttpServer()).get('/api/v1/support/tickets').set('Authorization', customerToken)).status).toBe(403);
    const list = await request(app.getHttpServer()).get('/api/v1/support/tickets').set('Authorization', adminToken);
    expect(list.status).toBe(200);
    expect(list.body.some((ticket: { id: string }) => ticket.id === created.body.id)).toBe(true);
    const updated = await request(app.getHttpServer()).patch(`/api/v1/support/tickets/${created.body.id}`)
      .set('Authorization', adminToken).send({ status: 'IN_PROGRESS' });
    expect(updated.body.status).toBe('IN_PROGRESS');
    for (let index = 0; index < 4; index++) expect((await request(app.getHttpServer()).post('/api/v1/support/tickets').send(body)).status).toBe(201);
    expect((await request(app.getHttpServer()).post('/api/v1/support/tickets').send(body)).status).toBe(429);
  });
});
