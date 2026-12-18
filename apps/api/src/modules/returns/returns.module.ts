import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ReturnRequestRecord, ReturnRequestSchema } from './return-request.schema.js';
import { RefundTransaction, RefundTransactionSchema } from './refund-transaction.schema.js';
import { ReturnsController } from './returns.controller.js';
import { ReturnsService } from './returns.service.js';

@Module({ imports: [AuthModule, OrdersModule, NotificationsModule,
  MongooseModule.forFeature([{ name: ReturnRequestRecord.name, schema: ReturnRequestSchema },
    { name: RefundTransaction.name, schema: RefundTransactionSchema }])],
  controllers: [ReturnsController], providers: [ReturnsService], exports: [ReturnsService] })
export class ReturnsModule {}
