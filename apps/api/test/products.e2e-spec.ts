import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import type { CreateProductInput, ProductDetail } from '@handmade/shared-types';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { REDIS_KV_STORE } from '../src/database/redis/redis-kv.service.js';
import { configureApiApp } from '../src/main.js';
import {
  PRODUCTS_REPOSITORY,
  type ProductsRepositoryPort,
} from '../src/modules/products/products.repository.js';

function createE2eRepo(): ProductsRepositoryPort {
  const store: ProductDetail[] = [
    {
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
      shortDescription: 'Sợi len mềm, nhẹ, ít xù và lên màu chuẩn.',
      descriptionTitle: 'Mềm, bền và dễ làm quen.',
      descriptionParagraphs: ['Milk Cotton là dòng len pha cotton có độ mềm vừa phải.'],
      recommendedUses: ['Thú bông amigurumi'],
      careInstructions: [
        { step: '01', title: 'Giặt nhẹ bằng tay', detail: 'Ưu tiên nước mát dưới 30°C.' },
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
      relatedProducts: [],
    },
    {
      id: 'prod-2',
      code: 'KIT-014',
      slug: 'bo-kit-moc-tulip',
      name: 'Bộ kit móc Tulip',
      categorySlug: 'bo-kit-diy',
      categoryName: 'Bộ kit DIY',
      priceVnd: 159000,
      stock: 28,
      status: 'active',
      tag: 'Cho người mới',
      visualTheme: 'mint',
      ratingAverage: 4.8,
      ratingCount: 89,
      featured: true,
      shortDescription: 'Bộ kit đầy đủ nguyên liệu và hướng dẫn cho người mới.',
      descriptionTitle: 'Đủ đồ, dễ bắt đầu.',
      descriptionParagraphs: ['Bộ kit kèm video hướng dẫn từng mũi móc.'],
      recommendedUses: ['Quà tặng thủ công'],
      careInstructions: [],
      benefits: [],
      specifications: [],
      variants: [],
      relatedProducts: [],
    },
  ];

  return {
    async findMany(query) {
      let filtered = store.filter((item) => {
        if (query.category && item.categorySlug !== query.category) return false;
        if (query.search && !item.name.toLowerCase().includes(query.search.toLowerCase())) {
          return false;
        }
        return true;
      });
      if (query.sort === 'price-asc') {
        filtered = [...filtered].sort((a, b) => a.priceVnd - b.priceVnd);
      } else if (query.sort === 'price-desc') {
        filtered = [...filtered].sort((a, b) => b.priceVnd - a.priceVnd);
      }
      const total = filtered.length;
      const start = (query.page - 1) * query.limit;
      const items = filtered
        .slice(start, start + query.limit)
        .map(({ relatedProducts: _r, ...rest }) => rest);
      return { items, total };
    },
    async findBySlug(slug) {
      const found = store.find((item) => item.slug === slug);
      if (!found) return null;
      return {
        ...found,
        relatedProducts: store.filter((item) => item.slug !== slug),
      };
    },
    async create(input: CreateProductInput) {
      const created: ProductDetail = {
        id: `prod-${store.length + 1}`,
        ...input,
        relatedProducts: [],
      };
      store.push(created);
      return created;
    },
    async updateById(id, input) {
      const idx = store.findIndex((item) => item.id === id || item.slug === id);
      if (idx === -1) return null;
      store[idx] = { ...store[idx]!, ...input };
      return store[idx]!;
    },
    async deleteById(id) {
      const idx = store.findIndex((item) => item.id === id || item.slug === id);
      if (idx === -1) return false;
      store.splice(idx, 1);
      return true;
    },
  };
}

describe('ProductsController (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PRODUCTS_REPOSITORY)
      .useValue(createE2eRepo())
      .overrideProvider(REDIS_KV_STORE)
      .useValue({
        async getJson() {
          return null;
        },
        async setJson() {},
        async del() {},
        async listKeys() {
          return [];
        },
      })
      .compile();

    app = configureApiApp(moduleRef.createNestApplication());
    await app.init();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('GET /api/v1/products returns paginated products and filters by category', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ category: 'len-soi', sort: 'price-asc' });

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.items[0]).toMatchObject({
      slug: 'len-milk-cotton-125g',
      priceVnd: 68000,
    });
  });

  it('GET /api/v1/products returns HTTP 400 for invalid query parameters', async () => {
    const badSort = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ sort: 'bad-sort' });
    expect(badSort.status).toBe(400);

    const badPage = await request(app.getHttpServer())
      .get('/api/v1/products')
      .query({ page: '0' });
    expect(badPage.status).toBe(400);
  });

  it('GET /api/v1/products/:slug returns product detail or HTTP 404 when missing', async () => {
    const ok = await request(app.getHttpServer()).get('/api/v1/products/len-milk-cotton-125g');
    expect(ok.status).toBe(200);
    expect(ok.body.slug).toBe('len-milk-cotton-125g');
    expect(ok.body.variants).toHaveLength(1);
    expect(ok.body.relatedProducts).toHaveLength(1);

    const missing = await request(app.getHttpServer()).get('/api/v1/products/khong-ton-tai');
    expect(missing.status).toBe(404);
  });

  it('supports POST, PATCH, and DELETE /api/v1/products CRUD operations', async () => {
    const login = await request(app.getHttpServer()).post('/api/v1/auth/login')
      .send({ email: 'admin@mayvalen.vn', password: 'handmade_admin_2026' });
    expect(login.status).toBe(201);
    const authorization = `Bearer ${login.body.accessToken}`;
    const denied = await request(app.getHttpServer()).post('/api/v1/products').send({});
    expect(denied.status).toBe(401);
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/products')
      .set('Authorization', authorization)
      .send({
        code: 'HM-099',
        slug: 'tui-len-hoa-cuc',
        name: 'Túi len hoa cúc',
        categorySlug: 'handmade',
        categoryName: 'Handmade',
        priceVnd: 245000,
        stock: 12,
        visualTheme: 'yellow',
        variants: [
          {
            sku: 'HM-099-VANG',
            color: 'Vàng bơ',
            weightOrSize: 'Mini',
            priceVnd: 245000,
            stock: 12,
          },
        ],
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.slug).toBe('tui-len-hoa-cuc');
    const createdId = createRes.body.id as string;

    const patchRes = await request(app.getHttpServer())
      .patch(`/api/v1/products/${createdId}`)
      .set('Authorization', authorization)
      .send({ priceVnd: 255000, stock: 9, changeReason: 'Điều chỉnh giá và tồn sau kiểm kê' });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.priceVnd).toBe(255000);
    expect(patchRes.body.stock).toBe(9);

    const deleteRes = await request(app.getHttpServer()).delete(`/api/v1/products/${createdId}`)
      .set('Authorization', authorization);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({ deleted: true, id: createdId });

    const verifyGone = await request(app.getHttpServer()).get('/api/v1/products/tui-len-hoa-cuc');
    expect(verifyGone.status).toBe(404);
  });
});
