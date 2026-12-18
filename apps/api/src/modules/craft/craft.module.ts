import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { User, UserSchema } from '../auth/user.schema.js';
import { Order, OrderSchema } from '../orders/order.schema.js';
import { CustomRequest, CustomRequestSchema } from './custom-request.schema.js';
import { CraftController } from './craft.controller.js';
import { CraftService } from './craft.service.js';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: CustomRequest.name, schema: CustomRequestSchema },
      { name: Order.name, schema: OrderSchema },
      { name: User.name, schema: UserSchema },
    ]),
  ],
  controllers: [CraftController],
  providers: [CraftService],
  exports: [CraftService],
})
export class CraftModule {}
