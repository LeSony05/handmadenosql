import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  type CatalogStats,
  CreateProductInputSchema,
  type PaginatedProducts,
  type ProductDetail,
  ProductListQuerySchema,
  UpdateProductInputSchema,
} from '@handmade/shared-types';
import {
  REDIS_KV_STORE,
  type RedisKeyValueStorePort,
} from '../../database/redis/redis-kv.service.js';
import { PRODUCTS_REPOSITORY, type ProductsRepositoryPort } from './products.repository.js';

const PRODUCT_DETAIL_CACHE_TTL_SECONDS = 1800;

@Injectable()
export class ProductsService {
  constructor(
    @Inject(PRODUCTS_REPOSITORY)
    private readonly repository: ProductsRepositoryPort,
    @Optional()
    @Inject(REDIS_KV_STORE)
    private readonly redisStore?: RedisKeyValueStorePort,
  ) {}

  async listProducts(rawQuery: Record<string, unknown> = {}): Promise<PaginatedProducts> {
    const parsed = ProductListQuerySchema.safeParse(rawQuery);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Tham số truy vấn danh sách sản phẩm không hợp lệ',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const query = parsed.data;
    const { items, total, facets } = await this.repository.findMany(query);
    const totalPages = total === 0 ? 0 : Math.ceil(total / query.limit);

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      totalPages,
      ...(facets ? { facets } : {}),
    };
  }

  async getProductBySlug(slug: string, useCache = true): Promise<ProductDetail> {
    const trimmed = slug?.trim();
    if (!trimmed) {
      throw new BadRequestException({ message: 'Slug sản phẩm không hợp lệ' });
    }

    const cacheKey = `cache:product:${trimmed}`;
    if (useCache && this.redisStore) {
      const cached = await this.redisStore.getJson<ProductDetail>(cacheKey).catch(() => null);
      if (
        cached?.data &&
        Array.isArray(cached.data.variants) &&
        Array.isArray(cached.data.relatedProducts)
      ) {
        return cached.data;
      }
    }

    const product = await this.repository.findBySlug(trimmed);
    if (!product) {
      throw new NotFoundException({
        message: `Không tìm thấy sản phẩm với slug "${trimmed}"`,
        slug: trimmed,
      });
    }

    if (useCache && this.redisStore) {
      await this.redisStore
        .setJson(cacheKey, product, PRODUCT_DETAIL_CACHE_TTL_SECONDS)
        .catch(() => undefined);
    }

    return product;
  }

  async getCatalogStats(): Promise<CatalogStats> {
    if (this.repository.getStats) {
      return this.repository.getStats();
    }

    const { items } = await this.repository.findMany({
      sort: 'popular',
      page: 1,
      limit: 48,
      status: 'active',
    });

    const grouped = new Map<
      string,
      {
        categorySlug: string;
        categoryName: string;
        prices: number[];
        totalStock: number;
        inventoryValueVnd: number;
      }
    >();

    for (const item of items) {
      const existing = grouped.get(item.categorySlug) ?? {
        categorySlug: item.categorySlug,
        categoryName: item.categoryName,
        prices: [],
        totalStock: 0,
        inventoryValueVnd: 0,
      };
      existing.prices.push(item.priceVnd);
      existing.totalStock += item.stock;
      existing.inventoryValueVnd += item.priceVnd * item.stock;
      grouped.set(item.categorySlug, existing);
    }

    const byCategory = Array.from(grouped.values()).map((entry) => ({
      categorySlug: entry.categorySlug,
      categoryName: entry.categoryName,
      productCount: entry.prices.length,
      totalStock: entry.totalStock,
      minPriceVnd: Math.min(...entry.prices),
      maxPriceVnd: Math.max(...entry.prices),
      avgPriceVnd: Math.round(
        entry.prices.reduce((sum, p) => sum + p, 0) / entry.prices.length,
      ),
      inventoryValueVnd: entry.inventoryValueVnd,
    }));

    const totalProducts = items.length;
    const totalStock = items.reduce((sum, item) => sum + item.stock, 0);
    const totalInventoryValueVnd = items.reduce(
      (sum, item) => sum + item.priceVnd * item.stock,
      0,
    );

    return {
      totalProducts,
      totalStock,
      averagePriceVnd:
        totalProducts > 0
          ? Math.round(items.reduce((sum, item) => sum + item.priceVnd, 0) / totalProducts)
          : 0,
      totalInventoryValueVnd,
      byCategory,
    };
  }

  async createProduct(rawInput: unknown, actorId = 'system'): Promise<ProductDetail> {
    const parsed = CreateProductInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Dữ liệu tạo sản phẩm không hợp lệ',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    return this.repository.create(parsed.data, actorId);
  }

  async updateProduct(id: string, rawInput: unknown, actorId = 'system'): Promise<ProductDetail> {
    const parsed = UpdateProductInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Dữ liệu cập nhật sản phẩm không hợp lệ',
        issues: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    // Zod defaults from the create schema survive partial() and would otherwise
    // clear variants or reset status on a narrow PATCH.
    const supplied = new Set(Object.keys(rawInput as Record<string, unknown>));
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([key]) => supplied.has(key))) as typeof parsed.data;
    const updated = await this.repository.updateById(id, patch, actorId);
    if (!updated) {
      throw new NotFoundException({
        message: `Không tìm thấy sản phẩm với định danh "${id}"`,
        id,
      });
    }

    if (this.redisStore) {
      await this.redisStore.del(`cache:product:${updated.slug}`).catch(() => undefined);
    }

    return updated;
  }

  async deleteProduct(id: string): Promise<{ deleted: true; id: string }> {
    const deleted = await this.repository.deleteById(id);
    if (!deleted) {
      throw new NotFoundException({
        message: `Không tìm thấy sản phẩm với định danh "${id}"`,
        id,
      });
    }

    if (this.redisStore) {
      await this.redisStore.del(`cache:product:${id}`).catch(() => undefined);
    }

    return { deleted: true, id };
  }
}
