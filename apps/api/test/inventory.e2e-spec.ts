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
import { Product } from '../src/modules/products/product.schema.js';
import { Order } from '../src/modules/orders/order.schema.js';

describe('Weighted average inventory receipts on isolated MongoDB', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let orders: Model<Order>;
  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    orders = app.get<Model<Order>>(getModelToken(Order.name));
  });
  afterEach(async () => { await app.close(); });

  it('requires opening cost, calculates weighted average and freezes checkout cost', async () => {
    const server = request(app.getHttpServer());
    const suffix = randomUUID().slice(0, 8);
    const slug = `inventory-${suffix}`;
    await products.create({ code: `INV-${suffix}`, slug, name: 'Cuộn len thử',
      categorySlug: 'len-soi', categoryName: 'Len sợi', priceVnd: 50000,
      stock: 10, variants: [], status: 'active' });
    const owner = await server.post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    const ownerToken = `Bearer ${owner.body.accessToken as string}`;
    const staffEmail = `stock-${suffix}@example.invalid`;
    const createdStaff = await server.post('/api/v1/auth/stock-staff').set('Authorization', ownerToken)
      .send({ fullName: 'Nhân viên kho', email: staffEmail, password: 'password123' });
    expect(createdStaff.status).toBe(201);
    const staff = await server.post('/api/v1/auth/login')
      .send({ email: staffEmail, password: 'password123' });
    const staffToken = `Bearer ${staff.body.accessToken as string}`;
    const supplier = await server.post('/api/v1/inventory/suppliers').set('Authorization', staffToken)
      .send({ name: `Xưởng len ${suffix}` });
    expect(supplier.status).toBe(201);
    const receipt = { reference: `RCPT-${suffix}`, supplierId: supplier.body.id,
      reason: 'Nhập thêm hàng từ xưởng cung cấp',
      lines: [{ productSlug: slug, quantity: 10, unitCostVnd: 30000 }] };
    expect((await server.post('/api/v1/inventory/receipts').set('Authorization', staffToken)
      .send(receipt)).status).toBe(409);
    expect((await server.post('/api/v1/inventory/opening-costs').set('Authorization', staffToken)
      .send({ productSlug: slug, unitCostVnd: 20000, reason: 'Giá vốn đầu kỳ theo sổ kho' })).status).toBe(403);
    expect((await server.post('/api/v1/inventory/opening-costs').set('Authorization', ownerToken)
      .send({ productSlug: slug, unitCostVnd: 20000, reason: 'Giá vốn đầu kỳ theo sổ kho' })).status).toBe(201);
    const received = await server.post('/api/v1/inventory/receipts').set('Authorization', staffToken).send(receipt);
    expect(received.status).toBe(201);
    expect(received.body.lines[0]).toMatchObject({ previousQuantity: 10,
      previousAverageCostVnd: 20000, averageCostVnd: 25000 });
    expect((await server.post('/api/v1/inventory/receipts').set('Authorization', staffToken)
      .send(receipt)).body.reference).toBe(receipt.reference);
    expect((await server.post('/api/v1/inventory/receipts').set('Authorization', staffToken)
      .send({ ...receipt, reason: 'Nội dung khác với mã phiếu đã dùng' })).status).toBe(409);
    expect(await products.findOne({ slug }).lean()).toMatchObject({ stock: 20, averageCostVnd: 25000 });
    const customer = await server.post('/api/v1/auth/register').send({ fullName: 'Khách hàng',
      email: `buyer-${suffix}@example.invalid`, password: 'password123' });
    expect((await server.get('/api/v1/inventory/receipts')
      .set('Authorization', `Bearer ${customer.body.accessToken as string}`)).status).toBe(403);
    const placed = await server.post('/api/v1/orders').set('Authorization', `Bearer ${customer.body.accessToken as string}`)
      .send({ paymentMethod: 'COD', items: [{ productSlug: slug, quantity: 1 }],
        shippingAddress: { recipientName: 'Người nhận', phone: '0901234567', street: '12 Đường thử',
          district: 'Hải Châu', ward: 'Phường Hải Châu', city: 'Đà Nẵng' } });
    expect(placed.status).toBe(201);
    expect(placed.body.costSnapshots).toBeUndefined();
    expect(await orders.findOne({ orderCode: placed.body.orderCode }).lean()).toMatchObject({
      costSnapshots: [{ unitCostVnd: 25000, quantity: 1, totalCostVnd: 25000 }],
    });
    await orders.collection.updateOne({ orderCode: placed.body.orderCode }, { $set: {
      createdAt: new Date('2031-03-01T00:00:00Z'), status: 'COMPLETED', paymentStatus: 'PAID',
      codStatus: 'REMITTED_TO_SHOP', codCollectedVnd: placed.body.totalVnd, codRemittedVnd: placed.body.totalVnd,
    } });
    const reportPath = '/api/v1/reports/finance?from=2031-03-01&to=2031-03-01';
    expect((await server.get(reportPath).set('Authorization', staffToken)).status).toBe(403);
    const report = await server.get(reportPath).set('Authorization', ownerToken);
    expect(report.status).toBe(200);
    expect(report.body).toMatchObject({ orderCount: 1, recognizedGoodsVnd: 50000,
      costOfGoodsVnd: 25000, missingCostOrders: 0, operatingProfitVnd: null });
  });

  it('preserves private SKU cost when an owner edits public variant details', async () => {
    const server = request(app.getHttpServer());
    const suffix = randomUUID().slice(0, 8);
    const slug = `cost-preserve-${suffix}`;
    await products.create({ code: `CP-${suffix}`, slug, name: 'Len lô nhuộm', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 40000, stock: 5, variants: [{ sku: `CP-${suffix}-RED`,
        color: 'Đỏ', weightOrSize: '100g', priceVnd: 40000, stock: 5, averageCostVnd: 18000 }] });
    const owner = await server.post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    const token = `Bearer ${owner.body.accessToken as string}`;
    const variant = { sku: `CP-${suffix}-RED`, color: 'Đỏ', weightOrSize: '100g',
      priceVnd: 42000, stock: 5 };
    const patched = await server.patch(`/api/v1/products/${slug}`).set('Authorization', token)
      .send({ variants: [variant], changeReason: 'Đổi giá bán theo bảng giá mới' });
    expect(patched.status).toBe(200);
    const stored = await products.findOne({ slug }).lean();
    expect((stored?.variants[0] as typeof variant & { averageCostVnd?: number }).averageCostVnd).toBe(18000);
    expect((await server.patch(`/api/v1/products/${slug}`).set('Authorization', token)
      .send({ variants: [{ ...variant, sku: `CP-${suffix}-NEW` }],
        changeReason: 'Đổi mã SKU trong danh mục' })).status).toBe(409);
  });

  it('requires owner approval and a current stock snapshot for inventory counts', async () => {
    const server = request(app.getHttpServer());
    const suffix = randomUUID().slice(0, 8);
    const slug = `count-${suffix}`;
    await products.create({ code: `CNT-${suffix}`, slug, name: 'Len kiểm kê', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 30000, stock: 5, variants: [] });
    const owner = await server.post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    const ownerToken = `Bearer ${owner.body.accessToken as string}`;
    const email = `stock-count-${suffix}@example.invalid`;
    expect((await server.post('/api/v1/auth/stock-staff').set('Authorization', ownerToken)
      .send({ fullName: 'Nhân viên kho', email, password: 'password123' })).status).toBe(201);
    const staff = await server.post('/api/v1/auth/login').send({ email, password: 'password123' });
    const staffToken = `Bearer ${staff.body.accessToken as string}`;
    const propose = () => server.post('/api/v1/inventory/counts').set('Authorization', staffToken)
      .send({ productSlug: slug, countedAvailable: 3, reason: 'Chênh lệch kiểm kê tại kệ số một' });
    const first = await propose();
    expect(first.status).toBe(201);
    expect(first.body.expectedAvailable).toBe(5);
    expect((await server.patch(`/api/v1/inventory/counts/${first.body.id}/decision`)
      .set('Authorization', staffToken).send({ approve: true })).status).toBe(403);
    expect((await products.findOne({ slug }).lean())?.stock).toBe(5);
    const approved = await server.patch(`/api/v1/inventory/counts/${first.body.id}/decision`)
      .set('Authorization', ownerToken).send({ approve: true });
    expect(approved.status).toBe(200);
    expect((await products.findOne({ slug }).lean())?.stock).toBe(3);
    expect((await server.patch(`/api/v1/inventory/counts/${first.body.id}/decision`)
      .set('Authorization', ownerToken).send({ approve: true })).status).toBe(409);
    const stale = await propose();
    expect(stale.status).toBe(201);
    await products.updateOne({ slug }, { $inc: { stock: -1 } });
    expect((await server.patch(`/api/v1/inventory/counts/${stale.body.id}/decision`)
      .set('Authorization', ownerToken).send({ approve: true })).status).toBe(409);
    expect((await products.findOne({ slug }).lean())?.stock).toBe(2);
  });
});
