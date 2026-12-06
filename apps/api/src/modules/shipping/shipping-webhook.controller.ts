import { Body, Controller, Headers, Inject, Post, UnauthorizedException } from '@nestjs/common';
import { GhnWebhookSchema } from '@handmade/shared-types';
import { GhnCarrierAdapter } from './carriers/ghn.adapter.js';
import { ShippingWebhookService } from './shipping-webhook.service.js';

@Controller('shipping/webhooks')
export class ShippingWebhookController {
  constructor(@Inject(GhnCarrierAdapter) private readonly ghn: GhnCarrierAdapter,
    @Inject(ShippingWebhookService) private readonly webhooks: ShippingWebhookService) {}
  @Post('ghn')
  async ghnEvent(@Body() body: unknown, @Headers('x-ghn-webhook-token') token?: string) {
    const parsed = GhnWebhookSchema.safeParse(body);
    if (!parsed.success || !this.ghn.verifyWebhook(token, parsed.data)) throw new UnauthorizedException('Webhook GHN không hợp lệ');
    return this.webhooks.apply(parsed.data);
  }
}
