import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OrderDetail } from '@handmade/shared-types';
import type { RedisKeyValueStorePort } from '../../../database/redis/redis-kv.service.js';
import { ShippingController } from '../shipping.controller.js';
import { ShippingService } from '../shipping.service.js';
import { ManualCarrierAdapter } from './manual.adapter.js';
import { CarrierTransientError, GhnCarrierAdapter } from './ghn.adapter.js';

describe('GHN carrier adapter', () => {
  const store = new Map<string, unknown>();
  const cache: RedisKeyValueStorePort = {
    async getJson<T>(key: string) { return store.has(key) ? { data: store.get(key) as T, ttlSeconds: 86400 } : null; },
    async setJson(key, value) { store.set(key, value); }, async del(key) { store.delete(key); }, async listKeys() { return []; },
  };
  const adapter = new GhnCarrierAdapter(cache);
  const address = { provinceName: 'Hồ Chí Minh', wardName: 'Phường Vũng Tàu', street: '15 Thùy Vân' };
  const parcel = { weightGrams: 600, lengthCm: 20, widthCm: 15, heightCm: 10, insuranceValueVnd: 100000 };
  const original = { enabled: process.env.GHN_ENABLED, token: process.env.GHN_TOKEN,
    shop: process.env.GHN_SHOP_ID, webhook: process.env.GHN_WEBHOOK_TOKEN };
  beforeEach(() => { store.clear(); process.env.GHN_ENABLED = 'true'; process.env.GHN_TOKEN = 'test-token';
    process.env.GHN_SHOP_ID = '12345'; process.env.GHN_WEBHOOK_TOKEN = 'webhook-test'; });
  afterEach(() => { vi.unstubAllGlobals(); for (const [key, value] of Object.entries({ GHN_ENABLED: original.enabled,
    GHN_TOKEN: original.token, GHN_SHOP_ID: original.shop, GHN_WEBHOOK_TOKEN: original.webhook })) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });

  it('resolves new administrative address, quotes fee/leadtime and caches catalogue', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url);
      const data = url.includes('province/all') ? [{ _id: 1, name: 'Hồ Chí Minh' }]
        : url.includes('ward/all-by') ? [{ _id: 2, name: 'Phường Vũng Tàu' }]
        : url.endsWith('/fee') ? { total: 22000 } : { leadtime: 1796812800 };
      return { ok: true, status: 200, json: async () => ({ code: 200, data }) };
    }));
    const result = await adapter.quoteFee({ address, ...parcel });
    expect(result.feeVnd).toBe(22000);
    expect(calls).toHaveLength(3);
    await adapter.quoteFee({ address, ...parcel });
    expect(calls).toHaveLength(4);
  });

  it('sends COD amount and stable client order code when creating shipment', async () => {
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      if (init.body) bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      const data = url.endsWith('/create') ? { order_code: 'GHN-ABC', expected_delivery_time: '2026-12-15T00:00:00Z' }
        : [{ _id: url.includes('/province/all') ? 1 : 2, name: url.includes('/province/all') ? 'Hồ Chí Minh' : 'Phường Vũng Tàu' }];
      return { ok: true, status: 200, json: async () => ({ code: 200, data }) };
    }));
    const order = { orderCode: 'ML-123', paymentMethod: 'COD', totalVnd: 130000, subtotalVnd: 100000,
      shippingAddress: { recipientName: 'Khách', phone: '0901234567', street: address.street,
        district: 'Quận 1', ward: address.wardName, city: address.provinceName },
      items: [{ productName: 'Len', productCode: 'LEN-01', quantity: 1, unitPriceVnd: 100000 }] } as OrderDetail;
    expect((await adapter.createShipment(order, { weightGrams: 600, lengthCm: 20, widthCm: 15,
      heightCm: 10, requiredNote: 'CHOXEMHANGKHONGTHU' })).trackingNumber).toBe('GHN-ABC');
    expect(bodies.at(-1)).toMatchObject({ client_order_code: 'ML-123', cod_amount: 130000, is_new_to_address: true });
  });

  it('uses GHN leadtime for a legacy district and ward route', async () => {
    const paths: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      paths.push(url);
      return { ok: true, status: 200, json: async () => ({ code: 200,
        data: url.endsWith('/fee') ? { total: 19000 } : { leadtime: 1796812800 } }) };
    }));
    const result = await adapter.quoteFee({ address: { ...address, districtId: 1444, wardCode: '20308' }, ...parcel });
    expect(result.feeVnd).toBe(19000);
    expect(paths).toEqual([expect.stringContaining('/fee'), expect.stringContaining('/leadtime')]);
  });

  it('falls back to manual quote for GHN timeout or 5xx', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('timeout'); }));
    const manual = new ManualCarrierAdapter(new ShippingService());
    const controller = new ShippingController(new ShippingService(), adapter, manual);
    const result = await controller.ghnQuote({ address, ...parcel, subtotalVnd: 100000 });
    expect(result).toMatchObject({ carrierCode: 'STANDARD', fallback: true });
    await expect(adapter.quoteFee({ address, ...parcel })).rejects.toBeInstanceOf(CarrierTransientError);
  });
});
