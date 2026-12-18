import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  CartItemInputSchema,
  SetCartLineQuantitySchema,
  MergeCartInputSchema,
  type CartItemSnapshot,
  type CartSnapshot,
  type ProductDetail,
} from '@handmade/shared-types';
import {
  REDIS_KV_STORE,
  type RedisKeyValueStorePort,
} from '../../database/redis/redis-kv.service.js';
import {
  PRODUCTS_REPOSITORY,
  type ProductsRepositoryPort,
} from '../products/products.repository.js';
import { ShippingService } from '../shipping/shipping.service.js';

export const GUEST_CART_TTL_SECONDS = 3 * 24 * 3600; // 3 days
export const USER_CART_TTL_SECONDS = 14 * 24 * 3600; // 14 days
export const PRODUCT_CACHE_TTL_SECONDS = 1800; // 30 minutes

@Injectable()
export class CartsService {
  constructor(
    @Inject(REDIS_KV_STORE)
    private readonly redisStore: RedisKeyValueStorePort,
    @Inject(PRODUCTS_REPOSITORY)
    private readonly productsRepository: ProductsRepositoryPort,
    @Optional() @Inject(ShippingService) private readonly shipping?: ShippingService,
  ) {}

  private buildCartKey(ownerType: 'guest' | 'user', ownerId: string): string {
    return ownerType === 'guest' ? `cart:guest:${ownerId}` : `cart:user:${ownerId}`;
  }

  private getDefaultTtl(ownerType: 'guest' | 'user'): number {
    return ownerType === 'guest' ? GUEST_CART_TTL_SECONDS : USER_CART_TTL_SECONDS;
  }

  private computeSnapshot(
    ownerType: 'guest' | 'user',
    ownerId: string,
    items: CartItemSnapshot[],
    ttlSeconds: number,
  ): CartSnapshot {
    const subtotalVnd = items.reduce((sum, item) => sum + item.lineTotalVnd, 0);
    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const shippingFeeVnd = (this.shipping ?? new ShippingService()).defaultCartFee(subtotalVnd, items.length > 0);

    return {
      ownerType,
      ownerId,
      redisKey: this.buildCartKey(ownerType, ownerId),
      ttlSeconds,
      items,
      itemCount,
      subtotalVnd,
      shippingFeeVnd,
      totalVnd: subtotalVnd + shippingFeeVnd,
    };
  }

  async getCachedProductBySlug(slug: string): Promise<ProductDetail | null> {
    const cacheKey = `cache:product:${slug}`;
    const cached = await this.redisStore.getJson<ProductDetail>(cacheKey);
    if (cached?.data && Array.isArray(cached.data.variants) && cached.data.id) {
      return cached.data;
    }

    const fromMongo = await this.productsRepository.findBySlug(slug);
    if (fromMongo) {
      await this.redisStore.setJson(cacheKey, fromMongo, PRODUCT_CACHE_TTL_SECONDS);
    }
    return fromMongo;
  }

  async getCart(ownerType: 'guest' | 'user', ownerId: string): Promise<CartSnapshot> {
    const key = this.buildCartKey(ownerType, ownerId);
    const defaultTtl = this.getDefaultTtl(ownerType);
    const stored = await this.redisStore.getJson<CartItemSnapshot[]>(key);

    if (!stored) {
      return this.computeSnapshot(ownerType, ownerId, [], defaultTtl);
    }

    return this.computeSnapshot(
      ownerType,
      ownerId,
      stored.data,
      stored.ttlSeconds > 0 ? stored.ttlSeconds : defaultTtl,
    );
  }

  async upsertCartItem(
    ownerType: 'guest' | 'user',
    ownerId: string,
    rawInput: unknown,
  ): Promise<CartSnapshot> {
    const parsed = CartItemInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Dữ liệu giỏ hàng không hợp lệ',
      });
    }

    const { productSlug, variantSku, quantity, customOptions } = parsed.data;
    const product = await this.getCachedProductBySlug(productSlug);
    if (!product || product.status !== 'active') {
      throw new NotFoundException(`Không tìm thấy sản phẩm "${productSlug}"`);
    }

    const variant =
      (variantSku
        ? product.variants.find((v) => v.sku === variantSku)
        : product.variants[0]) ?? null;
    if (variantSku && !variant && (
      product.variants.length || ![`${product.code}-DEFAULT`, `${product.code}-STD`].includes(variantSku)
    )) {
      throw new BadRequestException('Biến thể đã chọn không còn khả dụng');
    }

    const resolvedSku = variant ? variant.sku : `${product.code}-DEFAULT`;
    const resolvedLabel = variant
      ? `${variant.color} • ${variant.weightOrSize}`
      : product.categoryName;
    const unitPriceVnd = variant ? variant.priceVnd : product.priceVnd;
    const customKey = customOptions ? JSON.stringify(customOptions) : '';

    const current = await this.getCart(ownerType, ownerId);
    const items = [...current.items];
    const reservedInCart = items.filter((item) => item.productSlug === productSlug && item.variantSku === resolvedSku)
      .reduce((sum, item) => sum + item.quantity, 0);
    if (reservedInCart + quantity > Math.min(product.stock, variant?.stock ?? product.stock, 99)) {
      throw new BadRequestException('Số lượng giỏ hàng vượt tồn khả dụng');
    }
    const existingIndex = items.findIndex(
      (item) =>
        item.productSlug === productSlug &&
        item.variantSku === resolvedSku &&
        (item.customOptions ? JSON.stringify(item.customOptions) : '') === customKey,
    );

    if (existingIndex >= 0) {
      const nextQty = items[existingIndex]!.quantity + quantity;
      items[existingIndex] = {
        ...items[existingIndex]!,
        quantity: nextQty,
        lineTotalVnd: nextQty * unitPriceVnd,
      };
    } else {
      items.push({
        productId: product.id,
        productSlug: product.slug,
        productCode: product.code,
        productName: product.name,
        productType: product.productType,
        variantSku: resolvedSku,
        variantLabel: resolvedLabel,
        dyeLot: variant?.dyeLot,
        unitPriceVnd,
        quantity,
        lineTotalVnd: quantity * unitPriceVnd,
        visualTheme: product.visualTheme,
        ...(customOptions ? { customOptions } : {}),
      });
    }

    const ttl = this.getDefaultTtl(ownerType);
    const key = this.buildCartKey(ownerType, ownerId);
    await this.redisStore.setJson(key, items, ttl);

    return this.computeSnapshot(ownerType, ownerId, items, ttl);
  }

  async removeCartItem(
    ownerType: 'guest' | 'user',
    ownerId: string,
    productSlug: string,
  ): Promise<CartSnapshot> {
    const current = await this.getCart(ownerType, ownerId);
    const items = current.items.filter((item) => item.productSlug !== productSlug);
    const ttl = this.getDefaultTtl(ownerType);
    const key = this.buildCartKey(ownerType, ownerId);

    if (items.length === 0) {
      await this.redisStore.del(key);
    } else {
      await this.redisStore.setJson(key, items, ttl);
    }

    return this.computeSnapshot(ownerType, ownerId, items, ttl);
  }

  async setQuantity(ownerType: 'guest' | 'user', ownerId: string, raw: unknown): Promise<CartSnapshot> {
    const parsed = SetCartLineQuantitySchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Số lượng hoặc thông tin sản phẩm không hợp lệ');
    const { productSlug, variantSku, quantity, customOptions } = parsed.data;
    const cart = await this.getCart(ownerType, ownerId);
    const index = cart.items.findIndex((item) => item.productSlug === productSlug &&
      item.variantSku === variantSku &&
      JSON.stringify(item.customOptions ?? null) === JSON.stringify(customOptions ?? null));
    if (index < 0) throw new NotFoundException('Không tìm thấy dòng sản phẩm trong giỏ hàng');
    const items = [...cart.items];
    const existing = items[index]!;
    if (quantity) {
      const product = await this.productsRepository.findBySlug(productSlug);
      if (!product || product.status !== 'active') throw new NotFoundException('Sản phẩm không còn khả dụng');
      const variant = product.variants.find((entry) => entry.sku === variantSku);
      if (product.variants.length && !variant) throw new BadRequestException('Biến thể không còn khả dụng');
      const otherQuantity = items.filter((item, itemIndex) => itemIndex !== index &&
        item.productSlug === productSlug && item.variantSku === variantSku).reduce((sum, item) => sum + item.quantity, 0);
      if (otherQuantity + quantity > Math.min(product.stock, variant?.stock ?? product.stock, 99)) {
        throw new BadRequestException('Số lượng giỏ hàng vượt tồn khả dụng');
      }
      items[index] = { ...existing, quantity, lineTotalVnd: quantity * existing.unitPriceVnd };
    } else {
      items.splice(index, 1);
    }
    const ttl = this.getDefaultTtl(ownerType);
    const key = this.buildCartKey(ownerType, ownerId);
    if (items.length) await this.redisStore.setJson(key, items, ttl);
    else await this.redisStore.del(key);
    return this.computeSnapshot(ownerType, ownerId, items, items.length ? ttl : 0);
  }

  async clearCart(ownerType: 'guest' | 'user', ownerId: string): Promise<void> {
    await this.redisStore.del(this.buildCartKey(ownerType, ownerId));
  }

  async removePurchasedItems(
    ownerType: 'guest' | 'user', ownerId: string,
    purchasedItems: Pick<CartItemSnapshot, 'productSlug' | 'variantSku' | 'customOptions' | 'quantity'>[],
  ): Promise<CartSnapshot> {
    const current = await this.getCart(ownerType, ownerId);
    const items = [...current.items];
    let changed = false;
    for (const purchased of purchasedItems) {
      const index = items.findIndex((item) => item.productSlug === purchased.productSlug &&
        item.variantSku === purchased.variantSku &&
        JSON.stringify(item.customOptions ?? null) === JSON.stringify(purchased.customOptions ?? null));
      if (index < 0) continue;
      changed = true;
      const remaining = items[index]!.quantity - purchased.quantity;
      if (remaining <= 0) items.splice(index, 1);
      else items[index] = { ...items[index]!, quantity: remaining,
        lineTotalVnd: remaining * items[index]!.unitPriceVnd };
    }
    if (!changed) return current;
    const key = this.buildCartKey(ownerType, ownerId);
    if (items.length) await this.redisStore.setJson(key, items, current.ttlSeconds || this.getDefaultTtl(ownerType));
    else await this.redisStore.del(key);
    return this.computeSnapshot(ownerType, ownerId, items, items.length ? current.ttlSeconds : 0);
  }

  async mergeGuestCart(rawInput: unknown): Promise<CartSnapshot> {
    const parsed = MergeCartInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Thông tin gộp giỏ hàng không hợp lệ',
      });
    }

    const { guestSessionId, userId } = parsed.data;
    const [guestCart, userCart] = await Promise.all([
      this.getCart('guest', guestSessionId),
      this.getCart('user', userId),
    ]);

    const mergedMap = new Map<string, CartItemSnapshot>();
    for (const item of [...userCart.items, ...guestCart.items]) {
      const mapKey = JSON.stringify([item.productSlug, item.variantSku, item.customOptions ?? null]);
      const existing = mergedMap.get(mapKey);
      if (existing) {
        const nextQty = existing.quantity + item.quantity;
        mergedMap.set(mapKey, {
          ...existing,
          quantity: nextQty,
          lineTotalVnd: nextQty * existing.unitPriceVnd,
        });
      } else {
        mergedMap.set(mapKey, { ...item });
      }
    }

    const mergedItems: CartItemSnapshot[] = [];
    const remainingBySku = new Map<string, number>();
    for (const item of mergedMap.values()) {
      const product = await this.productsRepository.findBySlug(item.productSlug);
      if (!product || product.status !== 'active') continue;
      const variant = product.variants.find((entry) => entry.sku === item.variantSku);
      if (product.variants.length && !variant) continue;
      const stockKey = `${item.productSlug}:${variant?.sku ?? ''}`;
      const available = remainingBySku.get(stockKey) ?? Math.min(product.stock, variant?.stock ?? product.stock);
      const quantity = Math.min(item.quantity, available, 99);
      if (quantity < 1) continue;
      remainingBySku.set(stockKey, available - quantity);
      const unitPriceVnd = variant?.priceVnd ?? product.priceVnd;
      mergedItems.push({ ...item, quantity, unitPriceVnd, lineTotalVnd: quantity * unitPriceVnd,
        productName: product.name, productCode: product.code, dyeLot: variant?.dyeLot });
    }
    const userKey = this.buildCartKey('user', userId);
    await Promise.all([
      this.redisStore.setJson(userKey, mergedItems, USER_CART_TTL_SECONDS),
      this.redisStore.del(this.buildCartKey('guest', guestSessionId)),
    ]);

    return this.computeSnapshot('user', userId, mergedItems, USER_CART_TTL_SECONDS);
  }
}
