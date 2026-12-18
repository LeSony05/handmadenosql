import 'reflect-metadata';
import { createHmac, randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import type { INestApplication } from '@nestjs/common';
import type { Model } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureApiApp } from '../src/main.js';
import { Order } from '../src/modules/orders/order.schema.js';
import { Product } from '../src/modules/products/product.schema.js';
import { Voucher } from '../src/modules/vouchers/voucher.schema.js';
import { VnpayExpiryWorker } from '../src/modules/orders/vnpay-expiry.worker.js';
import { EmailLog } from '../src/modules/notifications/email-log.schema.js';
import { PaymentTransaction } from '../src/modules/orders/payment-transaction.schema.js';

const secret = 'vnpay-e2e-secret';
const tmnCode = 'DEMOV210';
const responseFields = [
  'vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode',
  'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo',
  'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo',
  'vnp_PromotionCode', 'vnp_PromotionAmount',
] as const;

describe('VNPAY IPN, querydr and expiry on handmade_test', () => {
  let app: INestApplication;
  let products: Model<Product>;
  let orders: Model<Order>;
  let vouchers: Model<Voucher>;
  let emailLogs: Model<EmailLog>;
  let transactions: Model<PaymentTransaction>;
  let customerToken: string;
  let adminToken: string;

  beforeEach(async () => {
    vi.stubEnv('VNPAY_ENV', 'sandbox');
    vi.stubEnv('VNPAY_TMN_CODE', tmnCode);
    vi.stubEnv('VNPAY_HASH_SECRET', secret);
    vi.stubEnv('VNPAY_RETURN_URL', 'https://staging.example.invalid/orders/vnpay-return');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
    products = app.get<Model<Product>>(getModelToken(Product.name));
    orders = app.get<Model<Order>>(getModelToken(Order.name));
    vouchers = app.get<Model<Voucher>>(getModelToken(Voucher.name));
    emailLogs = app.get<Model<EmailLog>>(getModelToken(EmailLog.name));
    transactions = app.get<Model<PaymentTransaction>>(getModelToken(PaymentTransaction.name));
    await Promise.all([products.init(), orders.init(), vouchers.init(), transactions.init()]);
    const customer = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Người mua VNPAY', email: `vnpay-${randomUUID()}@example.invalid`, password: 'test-only-1234',
    });
    expect(customer.status).toBe(201);
    customerToken = `Bearer ${customer.body.accessToken as string}`;
    const admin = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: 'admin@mayvalen.vn', password: 'handmade_admin_2026',
    });
    expect(admin.status).toBe(201);
    adminToken = `Bearer ${admin.body.accessToken as string}`;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await app.close();
  });

  async function checkout(stock = 1, voucherCode?: string) {
    const suffix = randomUUID().slice(0, 8);
    const slug = `vnpay-${suffix}`;
    await products.create({
      code: `VN-${suffix}`, slug, name: 'Sản phẩm VNPAY', categorySlug: 'len-soi',
      categoryName: 'Len sợi', priceVnd: 50000, stock, variants: [],
    });
    const response = await request(app.getHttpServer()).post('/api/v1/orders')
      .set('Authorization', customerToken).send({
        paymentMethod: 'VNPAY_QR', voucherCode,
        shippingAddress: { recipientName: 'Người kiểm thử', phone: '0901234567', street: '12 Đường thử',
          district: 'Quận 1', ward: 'Phường Bến Nghé', city: 'TP. Hồ Chí Minh' },
        items: [{ productSlug: slug, quantity: 1 }],
      });
    expect(response.status).toBe(201);
    expect(response.body.paymentUrl).toContain('vnp_SecureHash=');
    return { id: response.body.id as string, orderCode: response.body.orderCode as string,
      amount: (response.body.totalVnd as number) * 100, slug };
  }

  function signedIpn(id: string, amount: number, responseCode = '00', transactionStatus = '00') {
    const params: Record<string, string> = {
      vnp_Amount: String(amount), vnp_ResponseCode: responseCode, vnp_TmnCode: tmnCode,
      vnp_TransactionNo: '11405020', vnp_TransactionStatus: transactionStatus, vnp_TxnRef: id,
    };
    const canonical = new URLSearchParams(Object.entries(params).sort(([a], [b]) => a.localeCompare(b))).toString();
    return { ...params, vnp_SecureHash: createHmac('sha512', secret).update(canonical).digest('hex') };
  }

  async function ipn(query: Record<string, string>) {
    return request(app.getHttpServer()).get('/api/v1/orders/vnpay/ipn').query(query);
  }

  function mockQuerydr(order: { id: string; amount: number }, status: '00' | '01' | '02' | '91') {
    return vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, options) => {
      const requestBody = JSON.parse(String(options?.body)) as Record<string, string>;
      const { vnp_SecureHash, ...fields } = requestBody;
      expect(vnp_SecureHash).toBe(createHmac('sha512', secret).update(Object.values(fields).join('|')).digest('hex'));
      const data: Record<string, string> = {
        vnp_ResponseId: 'query-response', vnp_Command: 'querydr', vnp_ResponseCode: status === '91' ? '91' : '00',
        vnp_Message: 'Success', vnp_TmnCode: tmnCode, vnp_TxnRef: order.id,
        vnp_Amount: String(order.amount), vnp_BankCode: 'NCB', vnp_PayDate: '20261206200000',
        vnp_TransactionNo: '11405021', vnp_TransactionType: '01',
        vnp_TransactionStatus: status === '91' ? '' : status,
        vnp_OrderInfo: `Thanh toan don hang ${order.id}`, vnp_PromotionCode: '', vnp_PromotionAmount: '',
      };
      data.vnp_SecureHash = createHmac('sha512', secret)
        .update(responseFields.map((key) => data[key] ?? '').join('|')).digest('hex');
      return new Response(JSON.stringify(data));
    });
  }

  it('confirms a successful IPN, verifies return without changing state, and rejects duplicate IPN', async () => {
    const order = await checkout();
    const query = signedIpn(order.id, order.amount);
    const before = await request(app.getHttpServer()).get('/api/v1/orders/vnpay/verify-return').query(query);
    expect(before.body).toMatchObject({ verified: true, successful: true, status: 'PENDING', paymentStatus: 'PENDING' });
    expect((await ipn(query)).body.RspCode).toBe('00');
    expect((await ipn(query)).body.RspCode).toBe('02');
    const saved = await orders.findById(order.id).lean();
    expect(saved).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID', paymentTransactionNo: '11405020' });
    expect(saved?.paymentEvents?.map((event) => event.result)).toEqual(['APPLIED', 'DUPLICATE']);
    expect((await emailLogs.find({ kind: 'payment-update', to: saved?.customerEmail }).lean()).length).toBe(1);
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(0);
  });

  it.each([['24', '02'], ['51', '02']])('cancels failure %s and restores stock and voucher once', async (code, status) => {
    const voucherCode = `VN-${randomUUID().slice(0, 8).toUpperCase()}`;
    await vouchers.create({ code: voucherCode, description: 'VNPAY failure', discountType: 'fixed',
      discountValue: 5000, minOrderVnd: 0, maxDiscountVnd: 5000, active: true, usedCount: 0, usageLimit: 1 });
    const order = await checkout(1, voucherCode);
    expect((await vouchers.findOne({ code: voucherCode }).lean())?.usedCount).toBe(1);
    const query = signedIpn(order.id, order.amount, code, status);
    expect((await ipn(query)).body.RspCode).toBe('00');
    expect((await ipn(query)).body.RspCode).toBe('02');
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'FAILED', inventoryRestored: true });
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
    expect((await vouchers.findOne({ code: voucherCode }).lean())?.usedCount).toBe(0);
  });

  it('returns signature, amount and missing-order codes without changing stock', async () => {
    const order = await checkout();
    const good = signedIpn(order.id, order.amount);
    expect((await ipn({ ...good, vnp_SecureHash: '0'.repeat(128) })).body.RspCode).toBe('97');
    expect((await ipn(signedIpn(order.id, order.amount + 100))).body.RspCode).toBe('04');
    expect((await ipn(signedIpn('65a3010214aa9b4132678123', order.amount))).body.RspCode).toBe('01');
    expect((await orders.findById(order.id).lean())?.paymentStatus).toBe('PENDING');
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(0);
  });

  it('lets only admin reconcile a pending payment and applies a paid querydr result', async () => {
    const order = await checkout();
    mockQuerydr(order, '00');
    const path = `/api/v1/orders/${order.orderCode}/reconcile-payment`;
    expect((await request(app.getHttpServer()).post(path).set('Authorization', customerToken)).status).toBe(403);
    const result = await request(app.getHttpServer()).post(path).set('Authorization', adminToken);
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({ status: 'PAID', source: 'QUERYDR' });
    expect((await orders.findById(order.id).lean())?.paymentEvents?.[0]?.source).toBe('QUERYDR');
  });

  it('expires an unpaid order after querydr says not found and restores stock only once', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: { paymentExpiresAt: new Date(Date.now() - 3 * 60_000) } });
    mockQuerydr(order, '91');
    const worker = app.get(VnpayExpiryWorker);
    expect((await worker.runOnce()).expired).toBe(1);
    expect((await worker.runOnce()).expired).toBe(0);
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'EXPIRED', inventoryRestored: true });
    expect((await emailLogs.find({ kind: 'payment-update', to: (await orders.findById(order.id).lean())?.customerEmail }).lean()).length).toBe(1);
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
  });

  it('does not expire an order when querydr confirms payment near expiry', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: { paymentExpiresAt: new Date(Date.now() - 1000) } });
    mockQuerydr(order, '00');
    expect((await app.get(VnpayExpiryWorker).runOnce()).expired).toBe(0);
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CONFIRMED', paymentStatus: 'PAID', inventoryRestored: false });
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(0);
  });

  it('records late paid money after cancellation without reopening the order or taking stock again', async () => {
    const order = await checkout();
    await orders.updateOne({ _id: order.id }, { $set: { status: 'CANCELLED', paymentStatus: 'EXPIRED', inventoryRestored: true } });
    await products.updateOne({ slug: order.slug }, { $set: { stock: 1 } });
    const query = signedIpn(order.id, order.amount);
    expect((await ipn(query)).body.RspCode).toBe('00');
    expect((await ipn(query)).body.RspCode).toBe('02');
    expect(await orders.findById(order.id).lean()).toMatchObject({ status: 'CANCELLED', paymentStatus: 'PAID',
      paymentException: 'LATE_PAID_REFUND_PENDING', inventoryRestored: true });
    expect((await products.findOne({ slug: order.slug }).lean())?.stock).toBe(1);
    expect(await transactions.countDocuments({ orderCode: order.orderCode, result: 'LATE_PAID' })).toBe(1);
  });
});
