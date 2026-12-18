import { Module } from '@nestjs/common';
import { MongodbModule } from './database/mongodb/mongodb.module.js';
import { RedisModule } from './database/redis/redis.module.js';
import { HealthModule } from './health/health.module.js';
import { ActivityLogsModule } from './modules/activity-logs/activity-logs.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { CartsModule } from './modules/carts/carts.module.js';
import { CategoriesModule } from './modules/categories/categories.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { RecommendationsModule } from './modules/recommendations/recommendations.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { NosqlLabModule } from './modules/nosql-lab/nosql-lab.module.js';
import { VouchersModule } from './modules/vouchers/vouchers.module.js';
import { ShippingModule } from './modules/shipping/shipping.module.js';
import { ReturnsModule } from './modules/returns/returns.module.js';
import { UploadsModule } from './modules/uploads/uploads.module.js';
import { SupportModule } from './modules/support/support.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { CraftModule } from './modules/craft/craft.module.js';
import { StudioProjectsModule } from './modules/studio/studio-projects.module.js';

@Module({
  imports: [
    MongodbModule,
    RedisModule,
    HealthModule,
    CategoriesModule,
    ProductsModule,
    AuthModule,
    CartsModule,
    OrdersModule,
    ReviewsModule,
    ActivityLogsModule,
    RecommendationsModule,
    NosqlLabModule,
    VouchersModule,
    ShippingModule,
    ReturnsModule,
    UploadsModule,
    SupportModule,
    InventoryModule,
    ReportsModule,
    AuditModule,
    CraftModule,
    StudioProjectsModule,
  ],
})
export class AppModule {}
