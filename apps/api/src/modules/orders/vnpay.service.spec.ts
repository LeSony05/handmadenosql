import type { OrderDetail } from '@handmade/shared-types';
import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VnpayService } from './vnpay.service.js';

describe('VNPAY Sandbox', () => {
  const gateway = new VnpayService();
  const secret = 'sandbox-test-secret';
  const id = '65a3010214aa9b4132678123';

  beforeEach(() => {
    vi.stubEnv('VNPAY_TMN_CODE', 'DEMOV210');
    vi.stubEnv('VNPAY_HASH_SECRET', secret);
    vi.stubEnv('VNPAY_RETURN_URL', 'https://store.example/cart');
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it('creates a sandbox QR URL with amount scaled by 100 and GMT+7 timestamps', () => {
    const result = new URL(gateway.checkoutUrl({
      id, totalVnd: 68000, createdAt: '2026-12-05T12:10:45.000Z',
    } as OrderDetail, '::ffff:127.0.0.1'));
    expect(result.host).toBe('sandbox.vnpayment.vn');
    expect(result.searchParams.get('vnp_Amount')).toBe('6800000');
    expect(result.searchParams.get('vnp_BankCode')).toBe('VNPAYQR');
    expect(result.searchParams.get('vnp_CreateDate')).toBe('20261205191045');
    expect(result.searchParams.get('vnp_ExpireDate')).toBe('20261205192545');
    expect(result.searchParams.get('vnp_SecureHash')).toMatch(/^[\da-f]{128}$/);
  });

  it('accepts a signed IPN and rejects modified amounts or duplicate query parameters', () => {
    const query = {
      vnp_Amount: '6800000',
      vnp_ResponseCode: '00',
      vnp_TmnCode: 'DEMOV210',
      vnp_TransactionNo: '11405020',
      vnp_TransactionStatus: '00',
      vnp_TxnRef: id,
    };
    const signed = {
      ...query,
      vnp_SecureHash: createHmac('sha512', secret)
        .update(new URLSearchParams(query).toString()).digest('hex'),
    };
    expect(gateway.verifyNotification(signed)).toEqual({
      id, amount: 6800000, transactionNo: '11405020', successful: true,
      responseCode: '00', transactionStatus: '00', bankCode: undefined, payDate: undefined,
    });
    expect(gateway.verifyNotification({ ...signed, vnp_Amount: '6800100' })).toBeNull();
    expect(gateway.verifyNotification({ ...signed, vnp_Amount: ['6800000', '6800100'] })).toBeNull();
  });

  it('sends a signed querydr request and verifies the gateway response before using it', async () => {
    const keys = [
      'vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode',
      'vnp_TxnRef', 'vnp_Amount', 'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo',
      'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo',
      'vnp_PromotionCode', 'vnp_PromotionAmount',
    ] as const;
    const body: Record<string, string> = {
      vnp_ResponseId: 'response-1', vnp_Command: 'querydr', vnp_ResponseCode: '00',
      vnp_Message: 'Success', vnp_TmnCode: 'DEMOV210', vnp_TxnRef: id,
      vnp_Amount: '6800000', vnp_BankCode: 'NCB', vnp_PayDate: '20261205192045',
      vnp_TransactionNo: '11405020', vnp_TransactionType: '01', vnp_TransactionStatus: '00',
      vnp_OrderInfo: `Thanh toan don hang ${id}`, vnp_PromotionCode: '', vnp_PromotionAmount: '',
    };
    body.vnp_SecureHash = createHmac('sha512', secret)
      .update(keys.map((key) => body[key] ?? '').join('|')).digest('hex');
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify(body)));
    const order = { id, totalVnd: 68000, createdAt: '2026-12-05T12:10:45.000Z' } as OrderDetail;
    expect((await gateway.queryTransaction(order)).state).toBe('PAID');
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<string, string>;
    const { vnp_SecureHash: requestHash, ...fields } = sent;
    expect(requestHash).toBe(createHmac('sha512', secret).update(Object.values(fields).join('|')).digest('hex'));
    body.vnp_TransactionStatus = '02';
    await expect(gateway.queryTransaction(order)).rejects.toThrow('Kết quả đối soát VNPAY không hợp lệ');
  });

  it('requires an HTTPS return URL in production', () => {
    vi.stubEnv('VNPAY_ENV', 'production');
    expect(gateway.isAvailable()).toBe(false);
  });
});
