import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { CreateShipmentInput, GhnAddress, GhnQuoteInput, OrderDetail } from '@handmade/shared-types';
import { ShippingService } from '../shipping.service.js';
import type { CarrierPort, ShipmentResult } from './carrier.port.js';

@Injectable()
export class ManualCarrierAdapter implements CarrierPort {
  constructor(@Inject(ShippingService) private readonly shipping: ShippingService) {}
  async quoteFee(input: GhnQuoteInput) {
    if (input.subtotalVnd === undefined) throw new BadRequestException('Cần giá trị hàng hóa để báo phí giao thủ công');
    const quote = this.shipping.quote(input.address.provinceName, input.address.districtName ?? '', [], input.subtotalVnd);
    return { feeVnd: quote.feeVnd, estimatedDeliveryDate: quote.estimatedDeliveryDate };
  }
  async createShipment(order: OrderDetail, input: CreateShipmentInput): Promise<ShipmentResult> {
    if (!input.manualTrackingNumber) throw new BadRequestException('Cần nhập mã vận đơn thủ công trong Admin');
    return { trackingNumber: input.manualTrackingNumber, estimatedDeliveryDate: order.shipping?.estimatedDeliveryDate ?? new Date().toISOString().slice(0, 10), carrierCode: 'STANDARD' };
  }
  async cancelShipment(_trackingNumber: string) { throw new BadRequestException('Hãy hủy vận đơn thủ công với hãng vận chuyển'); }
  async getTracking(_trackingNumber: string) { return { status: 'MANUAL' }; }
  verifyWebhook() { return false; }
  async provinces() { return []; }
  async districts(_provinceId: number) { return []; }
  async wards(_districtId: number) { return []; }
  async resolveAddress(address: GhnAddress) { return address; }
}
