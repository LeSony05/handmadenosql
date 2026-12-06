import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ActivityEvent, ReviewSummary } from '@handmade/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';
import { ActivityLogsService, type CassandraActivityStorePort } from '../activity-logs/activity-logs.service.js';
import { ReviewsService, type ReviewsRepositoryPort } from './reviews.service.js';

class InMemoryReviewsRepo implements ReviewsRepositoryPort {
  private reviews: ReviewSummary[] = [];
  private completedOrders = new Set<string>(['ML-1026']);

  async isCompletedOrderForProduct(orderCode: string, _productSlug: string): Promise<boolean> {
    return this.completedOrders.has(orderCode);
  }

  async create(input: Omit<ReviewSummary, 'id' | 'createdAt'>): Promise<ReviewSummary> {
    const created: ReviewSummary = {
      id: `rev-${this.reviews.length + 1}`,
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.reviews.unshift(created);
    return created;
  }

  async findAll(productSlug?: string): Promise<ReviewSummary[]> {
    if (!productSlug) return [...this.reviews];
    return this.reviews.filter((r) => r.productSlug === productSlug);
  }

  async replyToReview(id: string, reply: string): Promise<ReviewSummary | null> {
    const found = this.reviews.find((r) => r.id === id);
    if (!found) return null;
    found.reply = reply;
    return found;
  }
}

class InMemoryCassandraStore implements CassandraActivityStorePort {
  private events: ActivityEvent[] = [];

  async appendEvent(event: Omit<ActivityEvent, 'storageEngine'>): Promise<ActivityEvent> {
    const stored: ActivityEvent = {
      ...event,
      storageEngine: 'cassandra',
    };
    this.events.unshift(stored);
    return stored;
  }

  async queryByActorAndDate(query: {
    actorId: string;
    dayBucket?: string;
    actionType?: ActivityEvent['actionType'];
    limit: number;
  }): Promise<ActivityEvent[]> {
    return this.events
      .filter((e) => {
        if (e.actorId !== query.actorId) return false;
        if (query.dayBucket && e.dayBucket !== query.dayBucket) return false;
        if (query.actionType && e.actionType !== query.actionType) return false;
        return true;
      })
      .slice(0, query.limit);
  }
}

describe('ReviewsService & ActivityLogsService (Stage 8)', () => {
  let reviewsService: ReviewsService;
  let activityService: ActivityLogsService;

  beforeEach(() => {
    reviewsService = new ReviewsService(new InMemoryReviewsRepo());
    activityService = new ActivityLogsService(new InMemoryCassandraStore());
  });

  it('creates a verified review only when the order is COMPLETED and rejects non-completed orders', async () => {
    const review = await reviewsService.createReview({
      productSlug: 'bo-kit-moc-tulip',
      orderCode: 'ML-1026',
      authorName: 'Thu Hà',
      rating: 5,
      comment: 'Hướng dẫn dễ hiểu, người mới làm được ngay!',
      variantLabel: 'Hồng phấn • Bộ đầy đủ',
    });

    expect(review.verifiedPurchase).toBe(true);
    expect(review.orderCode).toBe('ML-1026');

    await expect(
      reviewsService.createReview({
        productSlug: 'bo-kit-moc-tulip',
        orderCode: 'ML-PENDING-999',
        authorName: 'Thu Hà',
        rating: 5,
        comment: 'Đơn chưa hoàn thành không được đánh giá',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('records product-view and search activity into Cassandra partition (actorId, dayBucket) with clustering key occurredAt', async () => {
    const viewEvent = await activityService.recordActivity({
      actorId: 'user-1',
      actionType: 'VIEW_PRODUCT',
      productSlug: 'len-milk-cotton-125g',
    });

    expect(viewEvent.actorId).toBe('user-1');
    expect(viewEvent.dayBucket).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(viewEvent.storageEngine).toBe('cassandra');

    await activityService.recordActivity({
      actorId: 'user-1',
      actionType: 'SEARCH_CATALOG',
      searchQuery: 'len nhung',
    });

    const userHistory = await activityService.listUserActivity({
      actorId: 'user-1',
      dayBucket: viewEvent.dayBucket,
    });
    expect(userHistory.items).toHaveLength(2);

    const onlySearches = await activityService.listUserActivity({
      actorId: 'user-1',
      actionType: 'SEARCH_CATALOG',
    });
    expect(onlySearches.items).toHaveLength(1);
    expect(onlySearches.items[0]?.searchQuery).toBe('len nhung');
  });

  it('rejects invalid review rating with BadRequestException', async () => {
    await expect(
      reviewsService.createReview({
        productSlug: 'bo-kit-moc-tulip',
        orderCode: 'ML-1026',
        authorName: 'Thu Hà',
        rating: 9,
        comment: 'Sai số sao',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('accepts up to 3 valid review photos and rejects invalid file extensions', async () => {
    const review = await reviewsService.createReview({
      productSlug: 'bo-kit-moc-tulip',
      orderCode: 'ML-1026',
      authorName: 'Phương Linh',
      rating: 5,
      comment: 'Mở hộp thơm mùi hoa khô, rất ưng ý!',
      photos: ['https://cdn.example.com/unbox1.webp', 'https://cdn.example.com/unbox2.png'],
    });
    expect(review.photos).toHaveLength(2);

    await expect(
      reviewsService.createReview({
        productSlug: 'bo-kit-moc-tulip',
        orderCode: 'ML-1026',
        authorName: 'Phương Linh',
        rating: 5,
        comment: 'Thử file sai định dạng',
        photos: ['https://cdn.example.com/script.exe'],
      }),
    ).rejects.toThrow(BadRequestException);
  });
});
