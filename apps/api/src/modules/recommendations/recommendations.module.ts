import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module.js';
import { RecommendationsController } from './recommendations.controller.js';
import {
  NEO4J_RECOMMENDATION_GRAPH,
  Neo4jRecommendationGraphService,
  RecommendationsService,
} from './recommendations.service.js';

@Module({
  imports: [ProductsModule],
  controllers: [RecommendationsController],
  providers: [
    Neo4jRecommendationGraphService,
    {
      provide: NEO4J_RECOMMENDATION_GRAPH,
      useExisting: Neo4jRecommendationGraphService,
    },
    RecommendationsService,
  ],
  exports: [RecommendationsService, NEO4J_RECOMMENDATION_GRAPH],
})
export class RecommendationsModule {}
