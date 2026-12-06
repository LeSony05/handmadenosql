import { Body, Controller, Get, Headers, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthService } from '../auth/auth.service.js';
import { ReviewsService } from './reviews.service.js';

@Controller('reviews')
export class ReviewsController {
  constructor(
    @Inject(ReviewsService)
    private readonly reviewsService: ReviewsService,
    @Inject(AuthService)
    private readonly auth: AuthService,
  ) {}

  @Get()
  async listReviews(
    @Query('productSlug') productSlug?: string, @Headers('authorization') authorization?: string,
  ) {
    if (authorization) await this.auth.authenticate(authorization, 'admin');
    const result = await this.reviewsService.listReviews(productSlug);
    return authorization ? result : {
      items: result.items.map(({ orderCode: _orderCode, ...review }) => review),
    };
  }

  @Get('vouchers')
  async listVouchers(@Headers('authorization') authorization?: string) {
    return this.reviewsService.listVouchers((await this.auth.authenticate(authorization, 'customer')).sub);
  }

  @Post()
  async createReview(@Body() body: unknown, @Headers('authorization') authorization?: string) {
    const actor = await this.auth.authenticate(authorization, 'customer');
    return this.reviewsService.createReview(body, actor.sub);
  }

  @Patch(':id/reply')
  async replyToReview(
    @Param('id') id: string, @Body() body: { reply?: string }, @Headers('authorization') authorization?: string,
  ) {
    await this.auth.authenticate(authorization, 'admin');
    return this.reviewsService.replyToReview(id, body?.reply ?? '');
  }

  @Post('sync-ratings')
  async syncRatings(@Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.reviewsService.syncProductRatings();
  }
}
