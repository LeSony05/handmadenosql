import type { ProductDetail } from '@handmade/shared-types';
import { beforeEach, describe, expect, it } from 'vitest';
import { CartsService, GUEST_CART_TTL_SECONDS, USER_CART_TTL_SECONDS } from './carts.service.js';
import type { RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';
import type { ProductsRepositoryPort } from '../products/products.repository.js';

class InMemoryRedisStore implements RedisKeyValueStorePort {
  private map = new Map<string, { value: string; ttlSeconds: number }>();

  async getJson<T>(key: string): Promise<{ data: T; ttlSeconds: number } | null> {
    const entry = this.map.get(key);
    if (!entry) return null;
    return { data: JSON.parse(entry.value) as T, ttlSeconds: entry.ttlSeconds };
  }

  async setJson(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.map.set(key, { value: JSON.stringify(value), ttlSeconds });
  }

  async del(key: string): Promise<void> {
    this.map.delete(key);
  }

  async listKeys(prefix: string): Promise<Array<{ key: string; ttlSeconds: number }>> {
    return Array.from(this.map.entries())
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, entry]) => ({ key, ttlSeconds: entry.ttlSeconds }));
  }
}

const sampleProduct: ProductDetail = {
  id: 'prod-1',
  code: 'LEN-001',
  slug: 'len-milk-cotton-125g',
  name: 'Len Milk Cotton 125g',
  categorySlug: 'len-soi',
  categoryName: 'Len sợi',
  priceVnd: 68000,
  stock: 124,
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
  variants: [
    {
      sku: 'LEN-001-CORAL-125',
      color: 'Cam san hô',
      weightOrSize: '125g',
      priceVnd: 68000,
      stock: 24,
    },
  ],
  relatedProducts: [],
};

const stubProductsRepo: ProductsRepositoryPort = {
  async findMany() {
    return { items: [sampleProduct], total: 1 };
  },
  async findBySlug(slug) {
    return slug === sampleProduct.slug ? sampleProduct : null;
  },
  async create() {
    return sampleProduct;
  },
  async updateById() {
    return sampleProduct;
  },
  async deleteById() {
    return true;
  },
};

describe('CartsService (Redis cart & product cache with TTL)', () => {
  let service: CartsService;
  let redisStore: InMemoryRedisStore;

  beforeEach(() => {
    redisStore = new InMemoryRedisStore();
    service = new CartsService(redisStore, stubProductsRepo);
  });

  it('stores guest cart under cart:guest:{sessionId} with explicit TTL and caches products under cache:product:{slug}', async () => {
    const cart = await service.upsertCartItem('guest', 'sess-101', {
      productSlug: 'len-milk-cotton-125g',
      quantity: 2,
    });

    expect(cart.redisKey).toBe('cart:guest:sess-101');
    expect(cart.ttlSeconds).toBe(GUEST_CART_TTL_SECONDS);
    expect(cart.itemCount).toBe(2);
    expect(cart.subtotalVnd).toBe(136000);
    expect(cart.shippingFeeVnd).toBe(30000);
    expect(cart.totalVnd).toBe(166000);

    const cachedProduct = await redisStore.getJson('cache:product:len-milk-cotton-125g');
    expect(cachedProduct).not.toBeNull();
    expect(cachedProduct?.ttlSeconds).toBeGreaterThan(0);
  });

  it('merges guest cart into cart:user:{userId} upon login and clears guest cart key', async () => {
    await service.upsertCartItem('guest', 'sess-202', {
      productSlug: 'len-milk-cotton-125g',
      quantity: 2,
    });
    await service.upsertCartItem('user', 'user-1', {
      productSlug: 'len-milk-cotton-125g',
      quantity: 1,
    });

    const merged = await service.mergeGuestCart({
      guestSessionId: 'sess-202',
      userId: 'user-1',
    });

    expect(merged.redisKey).toBe('cart:user:user-1');
    expect(merged.ttlSeconds).toBe(USER_CART_TTL_SECONDS);
    expect(merged.itemCount).toBe(3);
    expect(merged.subtotalVnd).toBe(204000);

    const guestAfterMerge = await service.getCart('guest', 'sess-202');
    expect(guestAfterMerge.items).toHaveLength(0);
  });

  it('preserves separately personalized lines for the same SKU after login', async () => {
    for (const [owner, id, engravedName] of [
      ['user', 'user-1', 'Bé Bắp'],
      ['guest', 'guest-1', 'Bé Mây'],
    ] as const) {
      await service.upsertCartItem(owner, id, {
        productSlug: sampleProduct.slug,
        variantSku: sampleProduct.variants[0]!.sku,
        quantity: 1,
        customOptions: { engravedName },
      });
    }
    const merged = await service.mergeGuestCart({ guestSessionId: 'guest-1', userId: 'user-1' });
    expect(merged.items.map((item) => item.customOptions?.engravedName)).toEqual(['Bé Bắp', 'Bé Mây']);
  });

  it('removes only purchased quantities and keeps unselected cart lines', async () => {
    const purchasedLine = { productId: 'p1', productSlug: sampleProduct.slug,
      productCode: sampleProduct.code, productName: sampleProduct.name,
      variantSku: sampleProduct.variants[0]!.sku, variantLabel: 'Cam san hô • 125g',
      unitPriceVnd: 68000, quantity: 3, lineTotalVnd: 204000, visualTheme: 'coral' as const };
    const otherLine = { ...purchasedLine, productSlug: 'len-khac', quantity: 1, lineTotalVnd: 68000 };
    await redisStore.setJson('cart:user:user-1', [purchasedLine, otherLine], USER_CART_TTL_SECONDS);

    const updated = await service.removePurchasedItems('user', 'user-1', [
      { productSlug: purchasedLine.productSlug, variantSku: purchasedLine.variantSku, quantity: 2 },
    ]);

    expect(updated.items).toMatchObject([
      { productSlug: purchasedLine.productSlug, quantity: 1, lineTotalVnd: 68000 },
      { productSlug: otherLine.productSlug, quantity: 1, lineTotalVnd: 68000 },
    ]);
    expect(updated.ttlSeconds).toBe(USER_CART_TTL_SECONDS);
  });
});
