import { createHash, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { CreateShipmentInput, GhnAddress, GhnQuoteInput, GhnWebhook, OrderDetail } from '@handmade/shared-types';
import { loadEnvironment } from '../../../config/environment.js';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../../database/redis/redis-kv.service.js';
import type { CarrierPort, ShipmentResult } from './carrier.port.js';

type GhnResponse<T> = { code: number; message?: string; data: T };
type Province = { ProvinceID: number; ProvinceName: string };
type District = { DistrictID: number; DistrictName: string };
type Ward = { WardCode: string; WardName: string };
type NewProvince = { _id: number; name: string; extension_names?: string[] };
type NewWard = { _id: number; name: string; extension_names?: string[] };
export class CarrierTransientError extends Error {}

function normalized(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
}

@Injectable()
export class GhnCarrierAdapter implements CarrierPort {
  constructor(@Inject(REDIS_KV_STORE) private readonly cache: RedisKeyValueStorePort) {}

  private config() {
    const config = loadEnvironment();
    if (!config.ghnEnabled || !config.ghnToken || !config.ghnShopId || !config.ghnWebhookToken)
      throw new ServiceUnavailableException('GHN chưa được cấu hình đầy đủ');
    if (!config.ghnBaseUrl.startsWith('https://') && process.env.NODE_ENV === 'production')
      throw new ServiceUnavailableException('GHN production cần HTTPS');
    return config;
  }

  private async call<T>(path: string, method: 'GET' | 'POST', body?: object): Promise<T> {
    const config = this.config();
    let response: Response;
    try {
      response = await fetch(`${config.ghnBaseUrl.replace(/\/$/, '')}${path}`, {
        method, headers: { Token: config.ghnToken!, ShopId: String(config.ghnShopId), 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000),
      });
    } catch { throw new CarrierTransientError('GHN tạm thời không kết nối được'); }
    if (response.status >= 500) throw new CarrierTransientError(`GHN HTTP ${response.status}`);
    const payload = await response.json().catch(() => null) as GhnResponse<T> | null;
    if (!response.ok || payload?.code !== 200 || payload.data == null)
      throw new BadRequestException(`GHN từ chối yêu cầu: ${payload?.message ?? response.status}`);
    return payload.data;
  }

  private async cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    const cacheKey = `ghn:master:${key}`;
    const current = await this.cache.getJson<T>(cacheKey).catch(() => null);
    if (current) return current.data;
    const value = await load();
    await this.cache.setJson(cacheKey, value, 24 * 3600).catch(() => undefined);
    return value;
  }

  async provinces() {
    const rows = await this.cached('provinces', () => this.call<Province[]>('/master-data/province', 'GET'));
    return rows.map((row) => ({ id: row.ProvinceID, name: row.ProvinceName }));
  }
  async districts(provinceId: number) {
    if (!Number.isInteger(provinceId) || provinceId <= 0) throw new BadRequestException('Mã tỉnh không hợp lệ');
    const rows = await this.cached(`districts:${provinceId}`, () => this.call<District[]>(`/master-data/district?province_id=${provinceId}`, 'GET'));
    return rows.map((row) => ({ id: row.DistrictID, name: row.DistrictName }));
  }
  async wards(districtId: number) {
    if (!Number.isInteger(districtId) || districtId <= 0) throw new BadRequestException('Mã quận không hợp lệ');
    const rows = await this.cached(`wards:${districtId}`, () => this.call<Ward[]>(`/master-data/ward?district_id=${districtId}`, 'GET'));
    return rows.map((row) => ({ code: row.WardCode, name: row.WardName }));
  }
  private async newProvinces() {
    return this.cached('provinces-v3', () => this.call<NewProvince[]>('/v3/master-data/province/all?offset=0&limit=200', 'GET'));
  }
  private async newWards(provinceId: number) {
    return this.cached(`wards-v3:${provinceId}`, () => this.call<NewWard[]>(`/v3/master-data/ward/all-by-province-id?province_id=${provinceId}&offset=0&limit=200`, 'GET'));
  }
  async resolveAddress(address: GhnAddress): Promise<GhnAddress> {
    if (address.wardIdV2 || address.districtId && address.wardCode) return address;
    const province = (await this.newProvinces()).find((item) => [item.name, ...(item.extension_names ?? [])].some((name) => normalized(name) === normalized(address.provinceName)));
    if (!province) throw new BadRequestException('GHN không tìm thấy tỉnh/thành phố; cần chọn địa chỉ hợp lệ');
    const ward = (await this.newWards(province._id)).find((item) => [item.name, ...(item.extension_names ?? [])].some((name) => normalized(name) === normalized(address.wardName)));
    if (!ward) throw new BadRequestException('GHN không tìm thấy phường/xã; cần chọn địa chỉ hợp lệ');
    return { ...address, provinceName: province.name, wardName: ward.name, wardIdV2: ward._id };
  }

  async quoteFee(input: GhnQuoteInput) {
    const address = await this.resolveAddress(input.address);
    const isNew = Boolean(address.wardIdV2);
    const route = isNew ? { is_new_to_address: true, to_ward_id_v2: address.wardIdV2,
      to_address_v2: `${address.street}, ${address.wardName}, ${address.provinceName}` }
      : { to_district_id: address.districtId, to_ward_code: address.wardCode };
    const common = { ...route, service_type_id: input.weightGrams < 20000 ? 2 : 5, weight: input.weightGrams,
      length: input.lengthCm, width: input.widthCm, height: input.heightCm, insurance_value: input.insuranceValueVnd };
    const fee = await this.call<{ total: number }>('/v2/shipping-order/fee', 'POST', common);
    if (!Number.isInteger(fee.total) || fee.total < 0) throw new CarrierTransientError('GHN trả phí không hợp lệ');
    if (isNew) {
      // GHN leadtime v2 currently requires legacy district/ward codes; use the shop's conservative transit estimate.
      const eta = new Date(); eta.setUTCDate(eta.getUTCDate() + 5);
      return { feeVnd: fee.total, estimatedDeliveryDate: eta.toISOString().slice(0, 10) };
    }
    const time = await this.call<{ leadtime: number }>('/v2/shipping-order/leadtime', 'POST', common);
    if (!Number.isFinite(time.leadtime)) throw new CarrierTransientError('GHN trả thời gian giao không hợp lệ');
    return { feeVnd: fee.total, estimatedDeliveryDate: new Date(time.leadtime * 1000).toISOString().slice(0, 10) };
  }

  async createShipment(order: OrderDetail, input: CreateShipmentInput): Promise<ShipmentResult> {
    if (!order.shippingAddress.ward) throw new BadRequestException('Cần phường/xã để tạo vận đơn GHN');
    const address = await this.resolveAddress({ provinceName: order.shippingAddress.city,
      districtName: order.shippingAddress.district, wardName: order.shippingAddress.ward, street: order.shippingAddress.street });
    const isNew = Boolean(address.wardIdV2);
    const data = await this.call<{ order_code: string; expected_delivery_time: string }>('/v2/shipping-order/create', 'POST', {
      client_order_code: order.orderCode, payment_type_id: 1, required_note: input.requiredNote,
      to_name: order.shippingAddress.recipientName, to_phone: order.shippingAddress.phone,
      to_address: `${address.street}, ${address.wardName}, ${address.provinceName}`,
      to_ward_name: address.wardName, to_district_name: isNew ? '' : address.districtName,
      to_province_name: address.provinceName, is_new_to_address: isNew,
      weight: input.weightGrams, length: input.lengthCm, width: input.widthCm, height: input.heightCm,
      service_type_id: input.weightGrams < 20000 ? 2 : 5,
      content: order.items.map((item) => `${item.productName} x${item.quantity}`).join(', ').slice(0, 2000),
      items: order.items.map((item) => ({ name: item.productName, code: item.productCode,
        quantity: item.quantity, price: item.unitPriceVnd,
        ...(input.weightGrams >= 20000 ? { weight: Math.max(1, Math.floor(input.weightGrams / order.items.length)),
          length: input.lengthCm, width: input.widthCm, height: input.heightCm } : {}) })),
      cod_amount: order.paymentMethod === 'COD' ? order.totalVnd : 0,
      insurance_value: Math.min(order.subtotalVnd, 5000000), order_value: order.subtotalVnd,
    });
    if (!data.order_code || !data.expected_delivery_time) throw new CarrierTransientError('GHN trả vận đơn thiếu dữ liệu');
    return { trackingNumber: data.order_code, estimatedDeliveryDate: data.expected_delivery_time.slice(0, 10), carrierCode: 'GHN' };
  }

  async cancelShipment(trackingNumber: string) {
    const data = await this.call<Array<{ result: boolean; message?: string }>>('/v2/switch-status/cancel', 'POST', { order_codes: [trackingNumber], reason_code: 'GHN-CANCEL-OTHER' });
    if (!data[0]?.result) throw new BadRequestException(data[0]?.message ?? 'GHN không cho hủy vận đơn');
  }
  async getTracking(trackingNumber: string) {
    const data = await this.call<{ status: string; updated_date?: string }>(`/v2/shipping-order/detail?order_code=${encodeURIComponent(trackingNumber)}`, 'GET');
    return { status: data.status, updatedAt: data.updated_date };
  }
  async printLabelUrl(trackingNumber: string): Promise<string> {
    const data = await this.call<{ token: string }>('/v2/a5/gen-token', 'POST', { order_codes: [trackingNumber] });
    if (!data.token) throw new CarrierTransientError('GHN không trả mã in phiếu');
    const origin = new URL(this.config().ghnBaseUrl).origin;
    return `${origin}/a5/public-api/printA5?token=${encodeURIComponent(data.token)}`;
  }
  verifyWebhook(token: string | undefined, event: GhnWebhook) {
    const config = this.config();
    if (!token || event.ShopID !== config.ghnShopId) return false;
    const a = createHash('sha256').update(token).digest();
    const b = createHash('sha256').update(config.ghnWebhookToken!).digest();
    return timingSafeEqual(a, b);
  }
}
