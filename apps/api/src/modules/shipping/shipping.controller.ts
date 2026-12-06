import { Body, Controller, Inject, Post } from '@nestjs/common';
import { ShippingService } from './shipping.service.js';

@Controller('shipping')
export class ShippingController {
  constructor(@Inject(ShippingService) private readonly shipping: ShippingService) {}

  @Post('quote')
  quote(@Body() body: unknown) { return this.shipping.quotes(body); }
}
