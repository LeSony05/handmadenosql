import { Module, OnModuleInit } from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { RedisModule } from '../../database/redis/redis.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ProductsModule } from '../products/products.module.js';
import { Review, type ReviewDocument, ReviewSchema } from './review.schema.js';
import { ReviewsController } from './reviews.controller.js';
import {
  MongooseReviewsRepository,
  REVIEWS_REPOSITORY,
  ReviewsService,
} from './reviews.service.js';

@Module({
  imports: [
    AuthModule,
    RedisModule,
    ProductsModule,
    OrdersModule,
    MongooseModule.forFeature([{ name: Review.name, schema: ReviewSchema }]),
  ],
  controllers: [ReviewsController],
  providers: [
    MongooseReviewsRepository,
    {
      provide: REVIEWS_REPOSITORY,
      useExisting: MongooseReviewsRepository,
    },
    ReviewsService,
  ],
  exports: [ReviewsService, REVIEWS_REPOSITORY],
})
export class ReviewsModule implements OnModuleInit {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_CATALOG_SEED === 'true') return;
    try {
      const count = await this.reviewModel.countDocuments().exec();
      if (count > 0) return;

      await this.reviewModel.create([
        {
          productSlug: 'len-milk-cotton-125g',
          productName: 'Len Milk Cotton 125g',
          orderCode: 'ML-SEED-101',
          authorName: 'Minh Anh',
          rating: 5,
          comment:
            'Len mềm hơn mình nghĩ, màu san hô lên ảnh rất xinh. Mình dùng kim 3.5mm móc thú bông, sợi đều và gần như không bị tách.',
          variantLabel: 'Cam san hô • 125g',
          verifiedPurchase: true,
        },
        {
          productSlug: 'bo-kit-moc-tulip',
          productName: 'Bộ kit móc Tulip',
          orderCode: 'ML-1026',
          authorName: 'Thu Hà',
          rating: 5,
          comment: 'Hướng dẫn dễ hiểu, người mới làm được ngay trong buổi chiều.',
          variantLabel: 'Hồng phấn • Bộ đầy đủ',
          verifiedPurchase: true,
        },
      ]);
    } catch {
      // ignore seed errors in isolated tests
    }
  }
}
