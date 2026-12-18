import { BadRequestException, Injectable } from '@nestjs/common';
import { ShippingQuoteInputSchema, type CarrierCode, type CheckoutOrderItemInput, type ShippingQuote } from '@handmade/shared-types';

export const FREE_SHIPPING_THRESHOLD_VND = 499000;

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]/g, '');
}

@Injectable()
export class ShippingService {
  private zone(city: string, district: string) {
    const normalizedCity = normalize(city);
    const normalizedDistrict = normalize(district);
    const metro = normalizedCity.includes('hochiminh') || normalizedCity.includes('tphcm') ||
      normalizedCity.includes('saigon') || normalizedCity.includes('hanoi');
    if (metro && /^(quan|district)?(1|3|4|5|7|10|binhthanh|govap|phunhuan|caugiay|dongda)$/.test(normalizedDistrict)) return 'INNER';
    if (metro || ['dongnai', 'binhduong', 'longan', 'bacninh', 'hungyen', 'haiphong'].some((name) => normalizedCity.includes(name))) return 'NEAR';
    return 'FAR';
  }

  quote(city: string, district: string, items: CheckoutOrderItemInput[], subtotalVnd: number, carrierCode: CarrierCode = 'STANDARD', now = new Date()): ShippingQuote {
    if (carrierCode === 'GHN') throw new BadRequestException('Giá GHN phải lấy từ báo giá GHN theo địa chỉ và kích thước kiện');
    const zone = this.zone(city, district);
    const baseFee = zone === 'INNER' ? 30000 : zone === 'NEAR' ? 40000 : 50000;
    const isExpress = carrierCode === 'EXPRESS';
    const feeVnd = subtotalVnd >= FREE_SHIPPING_THRESHOLD_VND ? 0 : baseFee + (isExpress ? 20000 : 0);
    const leadTimeDays = items.some((item) => item.customOptions && Object.values(item.customOptions).some(Boolean)) ? 5 : 0;
    const transitDays = zone === 'INNER' ? (isExpress ? 1 : 2) : zone === 'NEAR' ? (isExpress ? 2 : 3) : (isExpress ? 3 : 5);
    const eta = new Date(now);
    eta.setUTCDate(eta.getUTCDate() + transitDays + leadTimeDays);
    return { carrierCode, carrierName: 'Mây & Len', serviceName: isExpress ? 'Giao nhanh' : 'Giao tiêu chuẩn',
      feeVnd, estimatedDeliveryDate: eta.toISOString().slice(0, 10), leadTimeDays };
  }

  quotes(raw: unknown) {
    const parsed = ShippingQuoteInputSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Thông tin báo giá vận chuyển không hợp lệ');
    const { city, district, ward, items, subtotalVnd, carrierCode } = parsed.data;
    return { quotes: (carrierCode ? [carrierCode] : ['STANDARD', 'EXPRESS'] as const)
      .map((code) => this.quote(city, district ?? ward ?? '', items, subtotalVnd, code)) };
  }

  defaultCartFee(subtotalVnd: number, hasItems: boolean) {
    return hasItems ? this.quote('TP. Hồ Chí Minh', 'Quận 1', [], subtotalVnd).feeVnd : 0;
  }
}
