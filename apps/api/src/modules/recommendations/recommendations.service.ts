import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import neo4j, { type Driver } from 'neo4j-driver';
import type {
  RecommendationItem,
  RecommendationResponse,
  VisualTheme,
} from '@handmade/shared-types';
import { loadEnvironment } from '../../config/environment.js';
import {
  PRODUCTS_REPOSITORY,
  type ProductsRepositoryPort,
} from '../products/products.repository.js';

export const NEO4J_RECOMMENDATION_GRAPH = Symbol('NEO4J_RECOMMENDATION_GRAPH');

export interface Neo4jRecommendationGraphPort {
  getRecommendationsForProduct(
    targetSlug: string,
    limit: number,
  ): Promise<RecommendationItem[] | null>;
  recordInteraction(input: {
    userId: string;
    productSlug: string;
    relation: 'VIEWED' | 'PURCHASED';
  }): Promise<void>;
}

@Injectable()
export class Neo4jRecommendationGraphService
  implements Neo4jRecommendationGraphPort, OnModuleInit, OnModuleDestroy
{
  private driver: Driver | null = null;
  private seeded = false;

  constructor(
    @Inject(PRODUCTS_REPOSITORY)
    private readonly productsRepository: ProductsRepositoryPort,
  ) {}

  private getDriver(): Driver | null {
    if (this.driver) return this.driver;
    const env = loadEnvironment();
    const uri = env.neo4jUri ?? 'bolt://127.0.0.1:7687';
    const user = env.neo4jUsername ?? 'neo4j';
    const pass = env.neo4jPassword ?? 'handmade_dev_password';

    try {
      this.driver = neo4j.driver(uri, neo4j.auth.basic(user, pass), {
        connectionTimeout: 2500,
      });
      return this.driver;
    } catch {
      this.driver = null;
      return null;
    }
  }

  async ensureGraphSeeded(): Promise<boolean> {
    if (this.seeded) return true;
    const driver = this.getDriver();
    if (!driver) return false;

    const session = driver.session();
    try {
      const { items: products } = await this.productsRepository.findMany({
        sort: 'popular',
        page: 1,
        limit: 48,
      });
      if (products.length === 0) return false;

      for (const product of products) {
        await session.run(
          `
          MERGE (c:Category {slug: $categorySlug})
          SET c.name = $categoryName
          MERGE (p:Product {slug: $slug})
          SET p.name = $name,
              p.categorySlug = $categorySlug,
              p.categoryName = $categoryName,
              p.priceVnd = $priceVnd,
              p.visualTheme = $visualTheme,
              p.ratingCount = $ratingCount
          MERGE (p)-[:BELONGS_TO]->(c)
          `,
          {
            slug: product.slug,
            name: product.name,
            categorySlug: product.categorySlug,
            categoryName: product.categoryName,
            priceVnd: product.priceVnd,
            visualTheme: product.visualTheme,
            ratingCount: product.ratingCount,
          },
        );
      }

      // Create demo User nodes and VIEWED / PURCHASED / SIMILAR_TO edges
      await session.run(`
        MERGE (u1:User {id: 'user-minh-anh', name: 'Minh Anh'})
        MERGE (u2:User {id: 'user-thu-ha', name: 'Thu Hà'})
        MERGE (u3:User {id: 'user-hai-yen', name: 'Hải Yến'})
        WITH u1, u2, u3
        MATCH (p1:Product {slug: 'len-milk-cotton-125g'})
        MATCH (p2:Product {slug: 'len-milk-cotton-mint'})
        MATCH (p3:Product {slug: 'len-cotton-lavender'})
        MATCH (p4:Product {slug: 'combo-len-pastel-5-mau'})
        MATCH (p5:Product {slug: 'bo-kim-moc-co-ban'})
        MATCH (p6:Product {slug: 'bo-kit-moc-tulip'})
        MERGE (u1)-[:PURCHASED {weight: 3}]->(p1)
        MERGE (u1)-[:PURCHASED {weight: 3}]->(p2)
        MERGE (u1)-[:VIEWED {weight: 1}]->(p4)
        MERGE (u2)-[:PURCHASED {weight: 3}]->(p1)
        MERGE (u2)-[:PURCHASED {weight: 3}]->(p3)
        MERGE (u2)-[:PURCHASED {weight: 3}]->(p5)
        MERGE (u3)-[:VIEWED {weight: 2}]->(p1)
        MERGE (u3)-[:PURCHASED {weight: 3}]->(p6)
        MERGE (p1)-[:SIMILAR_TO {score: 5}]->(p2)
        MERGE (p1)-[:SIMILAR_TO {score: 4}]->(p3)
        MERGE (p1)-[:SIMILAR_TO {score: 4}]->(p4)
      `);

      this.seeded = true;
      return true;
    } catch {
      return false;
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_CATALOG_SEED === 'true') return;
    await this.ensureGraphSeeded();
  }

  async getRecommendationsForProduct(
    targetSlug: string,
    limit: number,
  ): Promise<RecommendationItem[] | null> {
    const driver = this.getDriver();
    if (!driver) return null;

    await this.ensureGraphSeeded();
    const session = driver.session();

    try {
      const result = await session.run(
        `
        MATCH (target:Product {slug: $targetSlug})
        MATCH (rec:Product)
        WHERE rec.slug <> target.slug
        OPTIONAL MATCH (target)-[:BELONGS_TO]->(c:Category)<-[:BELONGS_TO]-(rec)
        OPTIONAL MATCH (target)<-[:PURCHASED|VIEWED]-(u:User)-[:PURCHASED|VIEWED]->(rec)
        OPTIONAL MATCH (target)-[sim:SIMILAR_TO]-(rec)
        WITH rec,
             CASE WHEN c IS NOT NULL THEN 3 ELSE 0 END AS catScore,
             COUNT(DISTINCT u) * 4 AS coUserScore,
             COALESCE(sim.score, 0) AS simScore
        WITH rec, (catScore + coUserScore + simScore) AS totalScore, coUserScore, catScore
        WHERE totalScore > 0
        RETURN rec.slug AS productSlug,
               rec.name AS productName,
               rec.categorySlug AS categorySlug,
               rec.categoryName AS categoryName,
               rec.priceVnd AS priceVnd,
               rec.visualTheme AS visualTheme,
               totalScore AS score,
               coUserScore AS coUserScore
        ORDER BY totalScore DESC, rec.ratingCount DESC
        LIMIT $limit
        `,
        {
          targetSlug,
          limit: neo4j.int(limit),
        },
      );

      if (result.records.length === 0) {
        return null;
      }

      return result.records.map((record) => {
        const coUserScore = Number(record.get('coUserScore'));
        const score = Number(record.get('score'));
        return {
          productSlug: String(record.get('productSlug')),
          productName: String(record.get('productName')),
          categorySlug: String(record.get('categorySlug')),
          categoryName: String(record.get('categoryName')),
          priceVnd: Math.trunc(Number(record.get('priceVnd'))),
          visualTheme: (String(record.get('visualTheme') || 'coral') as VisualTheme),
          reason:
            coUserScore > 0
              ? 'Khách xem & mua cùng trên đồ thị Neo4j'
              : 'Cùng nhóm danh mục & tương đồng trên Neo4j',
          score,
        };
      });
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  async recordInteraction(input: {
    userId: string;
    productSlug: string;
    relation: 'VIEWED' | 'PURCHASED';
  }): Promise<void> {
    const driver = this.getDriver();
    if (!driver) return;

    const session = driver.session();
    try {
      const relType = input.relation === 'PURCHASED' ? 'PURCHASED' : 'VIEWED';
      await session.run(
        `
        MERGE (u:User {id: $userId})
        MERGE (p:Product {slug: $productSlug})
        MERGE (u)-[r:${relType}]->(p)
        SET r.updatedAt = datetime()
        `,
        {
          userId: input.userId,
          productSlug: input.productSlug,
        },
      );
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.driver) {
      await this.driver.close().catch(() => undefined);
    }
  }
}

@Injectable()
export class RecommendationsService {
  constructor(
    @Inject(NEO4J_RECOMMENDATION_GRAPH)
    private readonly graphPort: Neo4jRecommendationGraphPort,
    @Inject(PRODUCTS_REPOSITORY)
    private readonly productsRepository: ProductsRepositoryPort,
  ) {}

  async getRecommendations(
    targetSlug: string,
    limit = 4,
  ): Promise<RecommendationResponse> {
    const targetProduct = await this.productsRepository.findBySlug(targetSlug);
    if (!targetProduct) {
      throw new NotFoundException(`Không tìm thấy sản phẩm "${targetSlug}"`);
    }

    try {
      const graphItems = await this.graphPort.getRecommendationsForProduct(targetSlug, limit);
      if (graphItems && graphItems.length > 0) {
        return {
          targetSlug,
          sourceEngine: 'neo4j',
          items: graphItems,
        };
      }
    } catch {
      // Fallback to MongoDB when Neo4j is down
    }

    const fallbackItems: RecommendationItem[] = targetProduct.relatedProducts
      .slice(0, limit)
      .map((item, idx) => ({
        productSlug: item.slug,
        productName: item.name,
        categorySlug: item.categorySlug,
        categoryName: item.categoryName,
        priceVnd: item.priceVnd,
        visualTheme: item.visualTheme,
        reason: 'Gợi ý dự phòng từ MongoDB theo danh mục & độ phổ biến',
        score: Math.max(1, 10 - idx),
      }));

    return {
      targetSlug,
      sourceEngine: 'mongodb-fallback',
      items: fallbackItems,
    };
  }
}
