import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { RedisModule } from '../../database/redis/redis.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { CatalogBootstrapService } from './catalog-bootstrap.service.js';
import { Product, ProductSchema } from './product.schema.js';
import { ProductsController } from './products.controller.js';
import {
  MongooseProductsRepository,
  PRODUCTS_REPOSITORY,
} from './products.repository.js';
import { ProductsService } from './products.service.js';

@Module({
  imports: [
    AuthModule,
    CategoriesModule,
    RedisModule,
    MongooseModule.forFeature([{ name: Product.name, schema: ProductSchema }]),
  ],
  controllers: [ProductsController],
  providers: [
    MongooseProductsRepository,
    {
      provide: PRODUCTS_REPOSITORY,
      useExisting: MongooseProductsRepository,
    },
    ProductsService,
    CatalogBootstrapService,
  ],
  exports: [ProductsService, PRODUCTS_REPOSITORY, MongooseModule],
})
export class ProductsModule {}
