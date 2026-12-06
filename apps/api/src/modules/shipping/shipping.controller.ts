import { Body, Controller, Get, Inject, Param, Post, ServiceUnavailableException } from '@nestjs/common';
import { GhnQuoteInputSchema } from '@handmade/shared-types';
import { GhnCarrierAdapter, CarrierTransientError } from './carriers/ghn.adapter.js';
import { ManualCarrierAdapter } from './carriers/manual.adapter.js';
import { loadEnvironment } from '../../config/environment.js';
import { ShippingService } from './shipping.service.js';

@Controller('shipping')
export class ShippingController {
  constructor(@Inject(ShippingService) private readonly shipping: ShippingService,
    @Inject(GhnCarrierAdapter) private readonly ghn: GhnCarrierAdapter,
    @Inject(ManualCarrierAdapter) private readonly manual: ManualCarrierAdapter) {}

  @Post('quote')
  quote(@Body() body: unknown) { return this.shipping.quotes(body); }

  @Post('ghn/quote')
  async ghnQuote(@Body() body: unknown) {
    const parsed = GhnQuoteInputSchema.safeParse(body);
    if (!parsed.success) throw new ServiceUnavailableException('Thông tin kiện hàng không hợp lệ');
    if (!loadEnvironment().ghnEnabled) return { ...(await this.manual.quoteFee(parsed.data)), carrierCode: 'STANDARD', fallback: true };
    try { return { ...(await this.ghn.quoteFee(parsed.data)), carrierCode: 'GHN', fallback: false }; }
    catch (error) {
      if (!(error instanceof CarrierTransientError)) throw error;
      return { ...(await this.manual.quoteFee(parsed.data)), carrierCode: 'STANDARD', fallback: true };
    }
  }

  @Get('ghn/provinces')
  provinces() { return this.ghn.provinces(); }

  @Get('ghn/districts/:provinceId')
  districts(@Param('provinceId') provinceId: string) { return this.ghn.districts(Number(provinceId)); }

  @Get('ghn/wards/:districtId')
  wards(@Param('districtId') districtId: string) { return this.ghn.wards(Number(districtId)); }
}
