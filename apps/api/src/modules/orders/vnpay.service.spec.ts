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
  afterEach(() => vi.unstubAllEnvs());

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
    });
    expect(gateway.verifyNotification({ ...signed, vnp_Amount: '6800100' })).toBeNull();
    expect(gateway.verifyNotification({ ...signed, vnp_Amount: ['6800000', '6800100'] })).toBeNull();
  });
});
