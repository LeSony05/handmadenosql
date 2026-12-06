import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Model } from 'mongoose';
import { Category, type CategoryDocument } from '../categories/category.schema.js';
import { Product, type ProductDocument } from './product.schema.js';

interface SeedPayload {
  categories: Array<Record<string, unknown>>;
  products: Array<Record<string, unknown>>;
}

@Injectable()
export class CatalogBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(CatalogBootstrapService.name);

  constructor(
    @InjectModel(Category.name)
    private readonly categoryModel: Model<CategoryDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_CATALOG_SEED === 'true') {
      return;
    }

    try {
      const currentDir = dirname(fileURLToPath(import.meta.url));
      const seedPath = resolve(
        currentDir,
        '../../../../../database-scripts/mongodb/seed/catalog.json',
      );
      if (!existsSync(seedPath)) {
        return;
      }

      const payload = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedPayload;

      let seededCategories = 0;
      let seededProducts = 0;
      for (const category of payload.categories) {
        const result = await this.categoryModel
          .updateOne({ slug: category.slug }, { $setOnInsert: category }, { upsert: true })
          .exec();
        seededCategories += result.upsertedCount;
      }

      for (const product of payload.products) {
        const result = await this.productModel
          .updateOne({ slug: product.slug }, { $setOnInsert: product }, { upsert: true })
          .exec();
        seededProducts += result.upsertedCount;
      }

      if (seededCategories || seededProducts) {
        this.logger.log(`Seeded ${seededCategories} categories and ${seededProducts} products into MongoDB`);
      }
    } catch (error) {
      this.logger.warn(`Catalog auto-seed skipped: ${(error as Error).message}`);
    }
  }
}
