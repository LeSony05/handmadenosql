import { Module } from '@nestjs/common';
import { RedisModule } from '../../database/redis/redis.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ProductsModule } from '../products/products.module.js';
import { CartsController } from './carts.controller.js';
import { CartsService } from './carts.service.js';
import { ShippingModule } from '../shipping/shipping.module.js';

@Module({
  imports: [AuthModule, RedisModule, ProductsModule, ShippingModule],
  controllers: [CartsController],
  providers: [CartsService],
  exports: [CartsService],
})
export class CartsModule {}
