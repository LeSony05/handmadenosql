import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { RecommendationsService } from './recommendations.service.js';

@Controller('recommendations')
export class RecommendationsController {
  constructor(
    @Inject(RecommendationsService)
    private readonly recommendationsService: RecommendationsService,
  ) {}

  @Get(':productSlug')
  async getRecommendations(
    @Param('productSlug') productSlug: string,
    @Query('limit') limit?: string,
  ) {
    const parsedLimit = limit ? Math.min(12, Math.max(1, Number(limit))) : 4;
    return this.recommendationsService.getRecommendations(productSlug, parsedLimit);
  }
}
