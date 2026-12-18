import { describe, expect, it } from 'vitest';
import { ShippingService } from './shipping.service.js';

describe('ShippingService', () => {
  const shipping = new ShippingService();
  const item = [{ productSlug: 'len', quantity: 1 }];
  const now = new Date('2026-12-06T00:00:00.000Z');

  it('quotes metro, nearby and distant provinces from one pricing policy', () => {
    expect(shipping.quote('TP. Hồ Chí Minh', 'Quận 1', item, 50000, 'STANDARD', now).feeVnd).toBe(30000);
    expect(shipping.quote('Bình Dương', 'Thủ Dầu Một', item, 50000, 'STANDARD', now).feeVnd).toBe(40000);
    expect(shipping.quote('Đà Nẵng', 'Hải Châu', item, 50000, 'STANDARD', now).feeVnd).toBe(50000);
    expect(shipping.quote('TP. Hồ Chí Minh', 'Quận 1', item, 50000, 'EXPRESS', now).feeVnd).toBe(50000);
  });

  it('applies free shipping and adds lead days for personalized products', () => {
    const plain = shipping.quote('Đà Nẵng', 'Hải Châu', item, 499000, 'STANDARD', now);
    const custom = shipping.quote('Đà Nẵng', 'Hải Châu', [{ ...item[0]!, customOptions: { engravedName: 'An' } }], 499000, 'STANDARD', now);
    expect(plain.feeVnd).toBe(0);
    expect(custom.feeVnd).toBe(0);
    expect(custom.leadTimeDays).toBe(5);
    expect(custom.estimatedDeliveryDate).toBe('2026-12-16');
  });

  it('quotes a current two-level address using its ward when no district exists', () => {
    const result = shipping.quotes({ city: 'Thành phố Hồ Chí Minh', ward: 'Phường Bến Nghé',
      items: item, subtotalVnd: 68000 });
    expect(result.quotes).toHaveLength(2);
    expect(result.quotes[0]?.feeVnd).toBe(40000);
    expect(() => shipping.quotes({ city: 'Thành phố Hồ Chí Minh', items: item,
      subtotalVnd: 68000 })).toThrow();
  });

  it('rejects GHN at checkout because the internal table is not a GHN price', () => {
    expect(() => shipping.quote('Đà Nẵng', 'Hải Châu', item, 100000, 'GHN', now)).toThrow();
  });
});
