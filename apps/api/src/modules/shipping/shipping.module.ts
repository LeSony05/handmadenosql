import { Module } from '@nestjs/common';
import { ShippingController } from './shipping.controller.js';
import { ShippingService } from './shipping.service.js';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../../database/redis/redis.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { Order, OrderSchema } from '../orders/order.schema.js';
import { GhnCarrierAdapter } from './carriers/ghn.adapter.js';
import { ManualCarrierAdapter } from './carriers/manual.adapter.js';
import { ShippingWebhookController } from './shipping-webhook.controller.js';
import { ShippingWebhookService } from './shipping-webhook.service.js';

@Module({ imports: [RedisModule, NotificationsModule, MongooseModule.forFeature([{ name: Order.name, schema: OrderSchema }])],
  controllers: [ShippingController, ShippingWebhookController],
  providers: [ShippingService, GhnCarrierAdapter, ManualCarrierAdapter, ShippingWebhookService],
  exports: [ShippingService, GhnCarrierAdapter, ManualCarrierAdapter] })
export class ShippingModule {}
