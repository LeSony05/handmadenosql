import type { CreateShipmentInput, GhnAddress, GhnQuoteInput, GhnWebhook, OrderDetail } from '@handmade/shared-types';

export interface ShipmentResult { trackingNumber: string; estimatedDeliveryDate: string; carrierCode: 'GHN' | 'STANDARD' }
export interface CarrierPort {
  quoteFee(input: GhnQuoteInput): Promise<{ feeVnd: number; estimatedDeliveryDate: string }>;
  createShipment(order: OrderDetail, input: CreateShipmentInput): Promise<ShipmentResult>;
  cancelShipment(trackingNumber: string): Promise<void>;
  getTracking(trackingNumber: string): Promise<{ status: string; updatedAt?: string }>;
  verifyWebhook(token: string | undefined, event: GhnWebhook): boolean;
  provinces(): Promise<Array<{ id: number; name: string }>>;
  districts(provinceId: number): Promise<Array<{ id: number; name: string }>>;
  wards(districtId: number): Promise<Array<{ code: string; name: string }>>;
  resolveAddress(address: GhnAddress): Promise<GhnAddress>;
}
