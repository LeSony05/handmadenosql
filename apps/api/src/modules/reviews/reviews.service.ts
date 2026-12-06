import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';
import {
  CreateReviewInputSchema,
  type ReviewSummary,
} from '@handmade/shared-types';
import { Order, type OrderDocument } from '../orders/order.schema.js';
import { Product, type ProductDocument } from '../products/product.schema.js';
import { Review, type ReviewDocument } from './review.schema.js';

export const REVIEWS_REPOSITORY = Symbol('REVIEWS_REPOSITORY');
const stars = [1, 2, 3, 4, 5];
const countRatings = Object.fromEntries(stars.map((rating) => [
  `star${rating}`, { $sum: { $cond: [{ $eq: ['$rating', rating] }, 1, 0] } },
]));

export interface ReviewsRepositoryPort {
  isCompletedOrderForProduct(orderCode: string, productSlug: string, userId?: string): Promise<boolean>;
  create(input: Omit<ReviewSummary, 'id' | 'createdAt'>, userId?: string): Promise<ReviewSummary>;
  findAll(productSlug?: string): Promise<ReviewSummary[]>;
  replyToReview(id: string, reply: string): Promise<ReviewSummary | null>;
  syncProductRatings?(): Promise<{ syncedProducts: number }>;
  availableVouchers?(userId: string): Promise<string[]>;
}

function toReviewSummary(doc: Review & { _id: unknown }): ReviewSummary {
  return {
    id: String(doc._id),
    productSlug: doc.productSlug,
    productName: doc.productName,
    orderCode: doc.orderCode,
    authorName: doc.authorName,
    rating: Math.trunc(doc.rating),
    comment: doc.comment,
    title: doc.title,
    variantLabel: doc.variantLabel,
    photos: Array.isArray(doc.photos) ? doc.photos : [],
    verifiedPurchase: Boolean(doc.verifiedPurchase),
    reply: doc.reply,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

@Injectable()
export class MongooseReviewsRepository implements ReviewsRepositoryPort {
  constructor(
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @Inject(REDIS_KV_STORE)
    private readonly cache: RedisKeyValueStorePort,
  ) {}

  async isCompletedOrderForProduct(orderCode: string, productSlug: string, userId?: string): Promise<boolean> {
    const order = await this.orderModel
      .findOne({
        orderCode,
        status: 'COMPLETED',
        'items.productSlug': productSlug,
        ...(userId ? { userId } : {}),
      })
      .lean()
      .exec();

    return Boolean(order);
  }

  async create(input: Omit<ReviewSummary, 'id' | 'createdAt'>, userId?: string): Promise<ReviewSummary> {
    const product = await this.productModel.findOne({ slug: input.productSlug }).lean().exec();
    const created = await this.reviewModel.create({
      ...input,
      userId,
      photos: input.photos ?? [],
      productName: product?.name ?? input.productName,
    }).catch((error: unknown) => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ConflictException('Sản phẩm này trong đơn hàng đã được đánh giá');
      }
      throw error;
    });
    const summary = toReviewSummary(created.toObject() as Review & { _id: unknown });

    // Subset Pattern (Spec UC06 & 4.2): push latest review keeping top 3 ($slice: 3)
    // and recalculate ratingAverage / ratingCount on san_pham
    const [stats] = await this.reviewModel
      .aggregate<{ avgRating: number; count: number; [star: `star${number}`]: number }>([
        { $match: { productSlug: input.productSlug } },
        {
          $group: {
            _id: '$productSlug',
            avgRating: { $avg: '$rating' },
            count: { $sum: 1 },
            ...countRatings,
          },
        },
      ])
      .exec();

    await this.productModel
      .updateOne(
        { slug: input.productSlug },
        {
          $push: {
            recentReviews: {
              $each: [
                {
                  reviewId: summary.id,
                  authorName: summary.authorName,
                  rating: summary.rating,
                  comment: summary.comment,
                  createdAt: summary.createdAt,
                },
              ],
              $sort: { createdAt: -1 },
              $slice: 3,
            },
          },
          $set: {
            ratingAverage: stats ? Math.round(stats.avgRating * 10) / 10 : summary.rating,
            ratingCount: stats ? stats.count : 1,
            ratingBreakdown: Object.fromEntries(stars.map((rating) => [
              String(rating), stats?.[`star${rating}`] ?? 0,
            ])),
          },
        },
      )
      .exec();

    await this.cache.del(`cache:product:${input.productSlug}`).catch(() => undefined);
    return summary;
  }

  async findAll(productSlug?: string): Promise<ReviewSummary[]> {
    const filter = productSlug ? { productSlug } : {};
    const docs = await this.reviewModel.find(filter).sort({ createdAt: -1 }).limit(30).lean().exec();
    return docs.map((doc) => toReviewSummary(doc as Review & { _id: unknown }));
  }

  async availableVouchers(userId: string): Promise<string[]> {
    const reviews = await this.reviewModel.find({ userId, voucherOrderCode: { $exists: false } })
      .select('_id').sort({ createdAt: -1 }).limit(30).lean().exec();
    return reviews.map(({ _id }) => `ML10${_id}`);
  }

  async replyToReview(id: string, reply: string): Promise<ReviewSummary | null> {
    const updated = await this.reviewModel
      .findByIdAndUpdate(id, { $set: { reply } }, { new: true })
      .lean()
      .exec();

    return updated ? toReviewSummary(updated as Review & { _id: unknown }) : null;
  }

  async syncProductRatings(): Promise<{ syncedProducts: number }> {
    // Aggregation Pipeline 4 (Spec 4.3.4): recompute rating summary and $merge into san_pham
    const grouped = await this.reviewModel
      .aggregate<{ _id: string }>([
        {
          $group: {
            _id: '$productSlug',
            ratingAverage: { $avg: '$rating' },
            ratingCount: { $sum: 1 },
          },
        },
      ])
      .exec();

    await this.reviewModel
      .aggregate([
        {
          $group: {
            _id: '$productSlug',
            avgRating: { $avg: '$rating' },
            totalReviews: { $sum: 1 },
            ...countRatings,
          },
        },
        {
          $project: {
            _id: 0,
            slug: '$_id',
            ratingAverage: { $round: ['$avgRating', 1] },
            ratingCount: '$totalReviews',
            ratingBreakdown: Object.fromEntries(stars.map((rating) => [String(rating), `$star${rating}`])),
            updatedAt: new Date(),
          },
        },
        {
          $merge: {
            into: 'san_pham',
            on: 'slug',
            whenMatched: 'merge',
            whenNotMatched: 'discard',
          },
        },
      ])
      .exec();

    for (const { _id: slug } of grouped) {
      await this.cache.del(`cache:product:${slug}`).catch(() => undefined);
    }
    return { syncedProducts: grouped.length };
  }
}

@Injectable()
export class ReviewsService {
  constructor(
    @Inject(REVIEWS_REPOSITORY)
    private readonly repository: ReviewsRepositoryPort,
  ) {}

  async createReview(rawInput: unknown, userId?: string): Promise<ReviewSummary & { voucherCode?: string }> {
    const parsed = CreateReviewInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Thông tin đánh giá không hợp lệ',
      });
    }

    const input = parsed.data;
    const isCompleted = await this.repository.isCompletedOrderForProduct(
      input.orderCode,
      input.productSlug,
      userId,
    );
    if (!isCompleted) {
      throw new ConflictException(
        `Chỉ được đánh giá sản phẩm sau khi đơn hàng "${input.orderCode}" đã ở trạng thái COMPLETED`,
      );
    }

    const saved = await this.repository.create({
      productSlug: input.productSlug,
      productName: input.productSlug,
      orderCode: input.orderCode,
      authorName: input.authorName,
      rating: input.rating,
      comment: input.comment,
      title: input.title,
      variantLabel: input.variantLabel,
      photos: input.photos ?? [],
      verifiedPurchase: true,
    }, userId);
    return userId ? { ...saved, voucherCode: `ML10${saved.id}` } : saved;
  }

  async listVouchers(userId: string) {
    return { items: await this.repository.availableVouchers?.(userId) ?? [] };
  }

  async listReviews(productSlug?: string): Promise<{ items: ReviewSummary[] }> {
    const items = await this.repository.findAll(productSlug);
    return { items };
  }

  async replyToReview(id: string, replyText: string): Promise<ReviewSummary> {
    if (!replyText?.trim()) {
      throw new BadRequestException('Nội dung phản hồi không được để trống');
    }
    const updated = await this.repository.replyToReview(id, replyText.trim());
    if (!updated) {
      throw new NotFoundException(`Không tìm thấy đánh giá "${id}"`);
    }
    return updated;
  }

  async syncProductRatings(): Promise<{ syncedProducts: number }> {
    if (this.repository.syncProductRatings) {
      return this.repository.syncProductRatings();
    }
    return { syncedProducts: 0 };
  }
}
