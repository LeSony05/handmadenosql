import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { CreateProductInput, ProductDetail } from '@handmade/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ProductsRepositoryPort } from './products.repository.js';
import { ProductsService } from './products.service.js';

function createFixtureProduct(overrides: Partial<ProductDetail> & { id: string; code: string; slug: string; name: string }): ProductDetail {
  return {
    id: overrides.id,
    code: overrides.code,
    slug: overrides.slug,
    name: overrides.name,
    categorySlug: overrides.categorySlug ?? 'len-soi',
    categoryName: overrides.categoryName ?? 'Len sợi',
    priceVnd: overrides.priceVnd ?? 68000,
    compareAtPriceVnd: overrides.compareAtPriceVnd,
    stock: overrides.stock ?? 24,
    status: overrides.status ?? 'active',
    tag: overrides.tag ?? 'Bán chạy',
    visualTheme: overrides.visualTheme ?? 'coral',
    ratingAverage: overrides.ratingAverage ?? 4.9,
    ratingCount: overrides.ratingCount ?? 128,
    featured: overrides.featured ?? false,
    shortDescription: overrides.shortDescription ?? 'Mô tả ngắn',
    descriptionTitle: overrides.descriptionTitle ?? 'Tiêu đề mô tả',
    descriptionParagraphs: overrides.descriptionParagraphs ?? ['Đoạn 1'],
    recommendedUses: overrides.recommendedUses ?? ['Thú bông amigurumi'],
    careInstructions: overrides.careInstructions ?? [],
    benefits: overrides.benefits ?? [],
    specifications: overrides.specifications ?? [],
    variants: overrides.variants ?? [
      {
        sku: `${overrides.code}-STD`,
        color: 'Cam san hô',
        colorHex: '#ec6847',
        material: 'Cotton',
        weightOrSize: '125g',
        priceVnd: overrides.priceVnd ?? 68000,
        stock: overrides.stock ?? 24,
      },
    ],
    relatedProducts: overrides.relatedProducts ?? [],
  };
}

class InMemoryProductsRepository implements ProductsRepositoryPort {
  private items: Array<ProductDetail & { createdAtMs: number }>;

  constructor(seed: Array<ProductDetail & { createdAtMs: number }>) {
    this.items = [...seed];
  }

  async findMany(query: {
    category?: string;
    search?: string;
    sort: 'newest' | 'price-asc' | 'price-desc' | 'popular';
    page: number;
    limit: number;
    featured?: boolean;
    status?: 'active' | 'draft' | 'archived';
  }) {
    let filtered = this.items.filter((item) => {
      if (query.status && item.status !== query.status) return false;
      if (query.category && item.categorySlug !== query.category) return false;
      if (query.featured !== undefined && item.featured !== query.featured) return false;
      if (query.search) {
        const needle = query.search.toLowerCase();
        const matchName = item.name.toLowerCase().includes(needle);
        const matchCode = item.code.toLowerCase().includes(needle);
        if (!matchName && !matchCode) return false;
      }
      return true;
    });

    filtered = [...filtered].sort((a, b) => {
      if (query.sort === 'price-asc') return a.priceVnd - b.priceVnd;
      if (query.sort === 'price-desc') return b.priceVnd - a.priceVnd;
      if (query.sort === 'newest') return b.createdAtMs - a.createdAtMs;
      return b.ratingCount - a.ratingCount;
    });

    const total = filtered.length;
    const start = (query.page - 1) * query.limit;
    const paged = filtered.slice(start, start + query.limit).map(({ createdAtMs: _c, relatedProducts: _r, ...rest }) => rest);

    return { items: paged, total };
  }

  async findBySlug(slug: string): Promise<ProductDetail | null> {
    const found = this.items.find((item) => item.slug === slug);
    if (!found) return null;
    const related = this.items
      .filter((item) => item.slug !== slug && item.status === 'active')
      .slice(0, 4)
      .map(({ createdAtMs: _c, relatedProducts: _r, ...rest }) => rest);
    const { createdAtMs: _c, ...detail } = found;
    return {
      ...detail,
      relatedProducts: related,
    };
  }

  async create(input: CreateProductInput): Promise<ProductDetail> {
    const created: ProductDetail & { createdAtMs: number } = {
      ...createFixtureProduct({
        id: `prod-${this.items.length + 1}`,
        code: input.code,
        slug: input.slug,
        name: input.name,
        categorySlug: input.categorySlug,
        categoryName: input.categoryName,
        priceVnd: input.priceVnd,
        compareAtPriceVnd: input.compareAtPriceVnd,
        stock: input.stock,
        status: input.status,
        tag: input.tag,
        visualTheme: input.visualTheme,
        featured: input.featured,
        variants: input.variants,
      }),
      createdAtMs: Date.now(),
    };
    this.items.push(created);
    const { createdAtMs: _c, ...detail } = created;
    return detail;
  }

  async updateById(id: string, input: Partial<CreateProductInput>): Promise<ProductDetail | null> {
    const index = this.items.findIndex((item) => item.id === id);
    if (index === -1) return null;
    const updated = {
      ...this.items[index]!,
      ...input,
    };
    this.items[index] = updated;
    const { createdAtMs: _c, ...detail } = updated;
    return detail;
  }

  async deleteById(id: string): Promise<boolean> {
    const before = this.items.length;
    this.items = this.items.filter((item) => item.id !== id);
    return this.items.length < before;
  }
}

describe('ProductsService', () => {
  let service: ProductsService;

  beforeEach(() => {
    const repository = new InMemoryProductsRepository([
      {
        ...createFixtureProduct({
          id: '1',
          code: 'LEN-001',
          slug: 'len-milk-cotton-125g',
          name: 'Len Milk Cotton 125g',
          categorySlug: 'len-soi',
          priceVnd: 68000,
          ratingCount: 128,
          featured: true,
        }),
        createdAtMs: 1000,
      },
      {
        ...createFixtureProduct({
          id: '2',
          code: 'KIT-014',
          slug: 'bo-kit-moc-tulip',
          name: 'Bộ kit móc Tulip',
          categorySlug: 'bo-kit-diy',
          categoryName: 'Bộ kit DIY',
          priceVnd: 159000,
          ratingCount: 89,
          featured: true,
        }),
        createdAtMs: 2000,
      },
      {
        ...createFixtureProduct({
          id: '3',
          code: 'HM-021',
          slug: 'tui-moc-daisy-mini',
          name: 'Túi móc Daisy mini',
          categorySlug: 'handmade',
          categoryName: 'Handmade',
          priceVnd: 289000,
          ratingCount: 46,
          featured: true,
        }),
        createdAtMs: 3000,
      },
      {
        ...createFixtureProduct({
          id: '4',
          code: 'LEN-002',
          slug: 'len-nhung-baby-blue',
          name: 'Len nhung Baby Blue',
          categorySlug: 'len-soi',
          priceVnd: 42000,
          ratingCount: 76,
          featured: false,
        }),
        createdAtMs: 4000,
      },
    ]);
    service = new ProductsService(repository);
  });

  it('filters by category and performs case-insensitive text search', async () => {
    const yarnOnly = await service.listProducts({ category: 'len-soi' });
    expect(yarnOnly.total).toBe(2);
    expect(yarnOnly.items.map((item) => item.slug)).toEqual([
      'len-milk-cotton-125g',
      'len-nhung-baby-blue',
    ]);

    const searched = await service.listProducts({ search: 'MILK COTTON' });
    expect(searched.total).toBe(1);
    expect(searched.items[0]?.slug).toBe('len-milk-cotton-125g');
  });

  it('supports all four sort values and pagination bounds', async () => {
    const cheapestFirst = await service.listProducts({ sort: 'price-asc' });
    expect(cheapestFirst.items.map((item) => item.priceVnd)).toEqual([42000, 68000, 159000, 289000]);

    const expensiveFirst = await service.listProducts({ sort: 'price-desc' });
    expect(expensiveFirst.items.map((item) => item.priceVnd)).toEqual([289000, 159000, 68000, 42000]);

    const newestFirst = await service.listProducts({ sort: 'newest' });
    expect(newestFirst.items[0]?.slug).toBe('len-nhung-baby-blue');

    const popularFirst = await service.listProducts({ sort: 'popular' });
    expect(popularFirst.items[0]?.slug).toBe('len-milk-cotton-125g');

    const paged = await service.listProducts({ sort: 'price-asc', page: 2, limit: 2 });
    expect(paged.page).toBe(2);
    expect(paged.limit).toBe(2);
    expect(paged.total).toBe(4);
    expect(paged.totalPages).toBe(2);
    expect(paged.items.map((item) => item.priceVnd)).toEqual([159000, 289000]);
  });

  it('returns empty results cleanly when no product matches', async () => {
    const empty = await service.listProducts({ search: 'khong-ton-tai-san-pham' });
    expect(empty).toEqual({
      items: [],
      total: 0,
      page: 1,
      limit: 12,
      totalPages: 0,
    });
  });

  it('rejects invalid pagination, invalid sort, or floating-point VND prices before hitting MongoDB', async () => {
    await expect(service.listProducts({ page: 0 })).rejects.toThrow(BadRequestException);
    await expect(service.listProducts({ sort: 'unsupported' })).rejects.toThrow(BadRequestException);
    await expect(
      service.createProduct({
        code: 'LEN-999',
        slug: 'len-gia-le',
        name: 'Len giá lẻ',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: 68000.5,
        stock: 10,
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws NotFoundException when a product slug or ID does not exist', async () => {
    await expect(service.getProductBySlug('khong-ton-tai')).rejects.toThrow(NotFoundException);
    await expect(service.updateProduct('missing-id', { priceVnd: 75000 })).rejects.toThrow(
      NotFoundException,
    );
    await expect(service.deleteProduct('missing-id')).rejects.toThrow(NotFoundException);
  });

  it('computes integer VND catalog statistics grouped by category', async () => {
    const stats = await service.getCatalogStats();
    expect(stats.totalProducts).toBe(4);
    expect(stats.totalStock).toBe(96);
    expect(Number.isInteger(stats.averagePriceVnd)).toBe(true);
    expect(stats.byCategory.length).toBe(3);
    const yarnStats = stats.byCategory.find((item) => item.categorySlug === 'len-soi');
    expect(yarnStats).toMatchObject({
      productCount: 2,
      minPriceVnd: 42000,
      maxPriceVnd: 68000,
    });
  });
});
