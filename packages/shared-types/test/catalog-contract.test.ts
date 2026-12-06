import { describe, expect, it } from 'vitest';
import {
  CategorySummarySchema,
  CreateProductInputSchema,
  formatVnd,
  PaginatedProductsSchema,
  ProductDetailSchema,
  ProductListQuerySchema,
  ProductSummarySchema,
  UpdateProductInputSchema,
} from '../src/index.js';

describe('shared catalog contract', () => {
  it('accepts valid category and product fixtures with integer VND pricing', () => {
    const category = CategorySummarySchema.parse({
      id: 'cat-yarn',
      slug: 'len-soi',
      name: 'Len sợi',
      description: '40+ bảng màu mềm mại',
      accentToken: 'rose',
      productCount: 4,
    });

    expect(category.slug).toBe('len-soi');

    const summary = ProductSummarySchema.parse({
      id: 'prod-1',
      code: 'LEN-001',
      slug: 'len-milk-cotton-125g',
      name: 'Len Milk Cotton 125g',
      categorySlug: 'len-soi',
      categoryName: 'Len sợi',
      priceVnd: 68000,
      compareAtPriceVnd: 78000,
      stock: 124,
      status: 'active',
      tag: 'Bán chạy',
      visualTheme: 'coral',
      ratingAverage: 4.9,
      ratingCount: 128,
      featured: true,
    });

    expect(summary.priceVnd).toBe(68000);
    expect(formatVnd(summary.priceVnd)).toBe('68.000đ');

    const detail = ProductDetailSchema.parse({
      ...summary,
      shortDescription: 'Sợi len mềm, nhẹ, ít xù và lên màu chuẩn.',
      descriptionTitle: 'Mềm, bền và dễ làm quen.',
      descriptionParagraphs: [
        'Milk Cotton là dòng len pha cotton có độ mềm vừa phải, bề mặt mịn và ít tách sợi.',
      ],
      recommendedUses: ['Đồ trang trí nhà', 'Thú bông amigurumi'],
      careInstructions: [
        {
          step: '01',
          title: 'Giặt nhẹ bằng tay',
          detail: 'Ưu tiên nước mát dưới 30°C và xà phòng dịu nhẹ.',
        },
      ],
      benefits: ['Thành phần: 60% cotton, 40% acrylic cao cấp'],
      specifications: [{ label: 'Mã sản phẩm', value: 'LEN-001' }],
      variants: [
        {
          sku: 'LEN-001-CORAL-125',
          color: 'Cam san hô',
          colorHex: '#ec6847',
          material: '60% Cotton, 40% Acrylic',
          weightOrSize: '125g',
          priceVnd: 68000,
          stock: 24,
        },
      ],
      relatedProducts: [summary],
    });

    expect(detail.variants[0]?.priceVnd).toBe(68000);

    const paginated = PaginatedProductsSchema.parse({
      items: [summary],
      total: 1,
      page: 1,
      limit: 12,
      totalPages: 1,
    });

    expect(paginated.total).toBe(1);
  });

  it('rejects negative or non-integer VND price, negative stock, and empty slug', () => {
    expect(() =>
      CreateProductInputSchema.parse({
        code: 'LEN-002',
        slug: '',
        name: 'Len lỗi',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: 68000,
        stock: 10,
      }),
    ).toThrow();

    expect(() =>
      CreateProductInputSchema.parse({
        code: 'LEN-002',
        slug: 'len-loi',
        name: 'Len lỗi',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: -1000,
        stock: 10,
      }),
    ).toThrow();

    expect(() =>
      CreateProductInputSchema.parse({
        code: 'LEN-002',
        slug: 'len-loi',
        name: 'Len lỗi',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: 68000.5,
        stock: 10,
      }),
    ).toThrow();

    expect(() =>
      CreateProductInputSchema.parse({
        code: 'LEN-002',
        slug: 'len-loi',
        name: 'Len lỗi',
        categorySlug: 'len-soi',
        categoryName: 'Len sợi',
        priceVnd: 68000,
        stock: -1,
      }),
    ).toThrow();

    expect(() =>
      UpdateProductInputSchema.parse({
        priceVnd: -500,
      }),
    ).toThrow();
  });

  it('rejects unsupported sort values and out-of-range pagination bounds', () => {
    const validQuery = ProductListQuerySchema.parse({
      category: 'len-soi',
      search: 'cotton',
      sort: 'price-asc',
      page: '2',
      limit: '12',
    });

    expect(validQuery).toEqual({
      category: 'len-soi',
      search: 'cotton',
      sort: 'price-asc',
      page: 2,
      limit: 12,
    });

    expect(() =>
      ProductListQuerySchema.parse({
        sort: 'random-order',
      }),
    ).toThrow();

    expect(() =>
      ProductListQuerySchema.parse({
        page: 0,
      }),
    ).toThrow();

    expect(() =>
      ProductListQuerySchema.parse({
        limit: 100,
      }),
    ).toThrow();
  });

  it('supports polymorphic productType, dyeLot, subset recentReviews, and category tree template', () => {
    const category = CategorySummarySchema.parse({
      id: 'cat-cotton',
      slug: 'len-cotton',
      name: 'Len Cotton',
      description: 'Len cotton chải kỹ',
      accentToken: 'rose',
      productCount: 4,
      parentId: 'cat-yarn',
      ancestors: [{ id: 'cat-yarn', name: 'Nguyên liệu len sợi', slug: 'len-soi' }],
      attributeTemplate: [
        { key: 'fiber_composition', label: 'Thành phần sợi', type: 'string', required: true },
      ],
    });
    expect(category.ancestors).toHaveLength(1);
    expect(category.attributeTemplate?.[0]?.key).toBe('fiber_composition');

    const detail = ProductDetailSchema.parse({
      id: 'prod-yarn-1',
      code: 'LEN-001',
      slug: 'len-milk-cotton-125g',
      name: 'Len Milk Cotton 125g',
      productType: 'yarn',
      categorySlug: 'len-soi',
      categoryName: 'Len sợi',
      priceVnd: 68000,
      stock: 50,
      attributes: {
        fiber_composition: '80% Cotton, 20% Acrylic',
        recommended_crochet_hook: '2.5mm - 3.0mm',
      },
      variants: [
        {
          sku: 'LEN-001-CORAL-A12',
          color: 'Cam san hô',
          weightOrSize: '125g',
          dyeLot: 'DL-2026-A12',
          priceVnd: 68000,
          stock: 50,
        },
      ],
      recentReviews: [
        {
          reviewId: 'rev-1',
          authorName: 'Trần Thị Mai',
          rating: 5,
          comment: 'Len rất mềm!',
          createdAt: '2026-10-12T08:30:00Z',
        },
      ],
    });
    expect(detail.productType).toBe('yarn');
    expect(detail.variants[0]?.dyeLot).toBe('DL-2026-A12');
    expect(detail.recentReviews).toHaveLength(1);
  });
});
