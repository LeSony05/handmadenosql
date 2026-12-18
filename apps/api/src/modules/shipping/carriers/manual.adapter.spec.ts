import { describe, expect, it } from 'vitest';
import { ManualCarrierAdapter } from './manual.adapter.js';
import { ShippingService } from '../shipping.service.js';

describe('ManualCarrierAdapter', () => {
  const adapter = new ManualCarrierAdapter(new ShippingService());
  const parcel = { address: { provinceName: 'Đà Nẵng', districtName: 'Hải Châu', wardName: 'Hải Châu',
    street: '12 Đường thử' }, weightGrams: 500, lengthCm: 20, widthCm: 15, heightCm: 10,
    insuranceValueVnd: 500000 };

  it('uses the goods subtotal, not insurance value, for the shop fee', async () => {
    expect((await adapter.quoteFee({ ...parcel, subtotalVnd: 100000 })).feeVnd).toBe(50000);
    expect((await adapter.quoteFee({ ...parcel, subtotalVnd: 500000 })).feeVnd).toBe(0);
    await expect(adapter.quoteFee(parcel)).rejects.toThrow('Cần giá trị hàng hóa');
  });
});
