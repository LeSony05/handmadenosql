import type { ProductDetail, RecommendationItem } from '@handmade/shared-types';
import { describe, expect, it } from 'vitest';
import {
  RecommendationsService,
  type Neo4jRecommendationGraphPort,
} from './recommendations.service.js';
import type { ProductsRepositoryPort } from '../products/products.repository.js';

const catalogItems: ProductDetail[] = [
  {
    id: '1',
    code: 'LEN-001',
    slug: 'len-milk-cotton-125g',
    name: 'Len Milk Cotton 125g',
    categorySlug: 'len-soi',
    categoryName: 'Len sợi',
    priceVnd: 68000,
    stock: 100,
    status: 'active',
    visualTheme: 'coral',
    ratingAverage: 4.9,
    ratingCount: 128,
    featured: true,
    shortDescription: '',
    descriptionTitle: '',
    descriptionParagraphs: [],
    recommendedUses: [],
    careInstructions: [],
    benefits: [],
    specifications: [],
    variants: [],
    relatedProducts: [],
  },
  {
    id: '2',
    code: 'LEN-003',
    slug: 'len-milk-cotton-mint',
    name: 'Len Milk Cotton Mint',
    categorySlug: 'len-soi',
    categoryName: 'Len sợi',
    priceVnd: 68000,
    stock: 64,
    status: 'active',
    visualTheme: 'mint',
    ratingAverage: 4.9,
    ratingCount: 94,
    featured: false,
    shortDescription: '',
    descriptionTitle: '',
    descriptionParagraphs: [],
    recommendedUses: [],
    careInstructions: [],
    benefits: [],
    specifications: [],
    variants: [],
    relatedProducts: [],
  },
];

const stubProductsRepo: ProductsRepositoryPort = {
  async findMany() {
    return { items: catalogItems, total: catalogItems.length };
  },
  async findBySlug(slug) {
    const found = catalogItems.find((i) => i.slug === slug);
    if (!found) return null;
    return {
      ...found,
      relatedProducts: catalogItems.filter((i) => i.slug !== slug),
    };
  },
  async create() {
    return catalogItems[0]!;
  },
  async updateById() {
    return catalogItems[0]!;
  },
  async deleteById() {
    return true;
  },
};

describe('RecommendationsService (Neo4j Graph + MongoDB Fallback)', () => {
  it('returns graph recommendations from Neo4j when graph traversal succeeds', async () => {
    const graphPort: Neo4jRecommendationGraphPort = {
      async getRecommendationsForProduct(_slug, _limit): Promise<RecommendationItem[] | null> {
        return [
          {
            productSlug: 'len-milk-cotton-mint',
            productName: 'Len Milk Cotton Mint',
            categorySlug: 'len-soi',
            categoryName: 'Len sợi',
            priceVnd: 68000,
            visualTheme: 'mint',
            reason: 'Khách mua cùng và cùng nhóm Len sợi (Neo4j)',
            score: 15,
          },
        ];
      },
      async recordInteraction() {
        // no-op
      },
    };

    const service = new RecommendationsService(graphPort, stubProductsRepo);
    const result = await service.getRecommendations('len-milk-cotton-125g', 4);

    expect(result.sourceEngine).toBe('neo4j');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.productSlug).toBe('len-milk-cotton-mint');
  });

  it('falls back to MongoDB category and popularity query when Neo4j throws or is unavailable', async () => {
    const brokenGraphPort: Neo4jRecommendationGraphPort = {
      async getRecommendationsForProduct() {
        throw new Error('Neo4j Bolt connection refused');
      },
      async recordInteraction() {
        throw new Error('Neo4j down');
      },
    };

    const service = new RecommendationsService(brokenGraphPort, stubProductsRepo);
    const result = await service.getRecommendations('len-milk-cotton-125g', 4);

    expect(result.sourceEngine).toBe('mongodb-fallback');
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0]?.productSlug).toBe('len-milk-cotton-mint');
  });
});
