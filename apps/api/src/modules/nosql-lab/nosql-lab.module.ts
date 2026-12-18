import { Module } from '@nestjs/common';
import { RedisModule } from '../../database/redis/redis.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ProductsModule } from '../products/products.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { NosqlLabController } from './nosql-lab.controller.js';
import { NosqlLabService } from './nosql-lab.service.js';

@Module({
  imports: [AuthModule, RedisModule, ProductsModule, NotificationsModule],
  controllers: [NosqlLabController],
  providers: [NosqlLabService],
  exports: [NosqlLabService],
})
export class NosqlLabModule {}
