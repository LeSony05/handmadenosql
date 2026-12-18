import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  HttpException,
  HttpStatus,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { InjectConnection } from '@nestjs/mongoose';
import { Client as CassandraClient } from 'cassandra-driver';
import { Types, type Connection } from 'mongoose';
import neo4j, { type Driver } from 'neo4j-driver';
import { loadEnvironment } from '../../config/environment.js';
import {
  REDIS_KV_STORE,
  RedisKeyValueService,
  type RedisKeyValueStorePort,
} from '../../database/redis/redis-kv.service.js';
import { ProviderEmailTransport } from '../notifications/email.service.js';
import {
  CASSANDRA_ACTIVITY_TABLE,
  CASSANDRA_KEYSPACE,
} from '../activity-logs/activity-logs.service.js';
import {
  PRODUCTS_REPOSITORY,
  type ProductsRepositoryPort,
} from '../products/products.repository.js';

const LEADERBOARD_KEY = 'leaderboard:hot_products';
const FLASH_SALE_TTL_SECONDS = 6 * 60 * 60; // 6 giờ

interface FlashSaleConfig {
  slug: string;
  discountPercent: number;
  totalSlots: number;
}

const FLASH_SALE_CONFIGS: FlashSaleConfig[] = [
  { slug: 'len-milk-cotton-125g', discountPercent: 25, totalSlots: 20 },
  { slug: 'tho-bong-moc-tay-mo', discountPercent: 20, totalSlots: 10 },
  { slug: 'bo-kit-moc-hoa-tulip', discountPercent: 30, totalSlots: 15 },
  { slug: 'bo-kim-moc-can-nhua-deo-9-co', discountPercent: 22, totalSlots: 12 },
];

export interface RedisKeySnapshot {
  key: string;
  ttlSeconds: number;
  group: 'cart' | 'cache' | 'leaderboard' | 'flashsale' | 'other';
}

export interface GraphNodeSnapshot {
  id: string;
  label: string;
  type: 'Category' | 'Product' | 'User';
  meta?: string;
}

export interface GraphEdgeSnapshot {
  source: string;
  target: string;
  type: string;
}

export interface CassandraEventSnapshot {
  actorId: string;
  dayBucket: string;
  occurredAt: string;
  actionType: string;
  productSlug: string | null;
  searchQuery: string | null;
}

export interface LowDyeLotAlert {
  productSlug: string;
  productName: string;
  sku: string;
  color: string;
  dyeLot: string;
  stock: number;
}

export interface FlashSaleItemDto {
  slug: string;
  name: string;
  categoryName: string;
  imageUrl?: string;
  originalPriceVnd: number;
  salePriceVnd: number;
  discountPercent: number;
  totalSlots: number;
  remainingSlots: number;
  ttlSeconds: number;
  redisKey: string;
}

export interface LeaderboardItemDto {
  rank: number;
  slug: string;
  name: string;
  categoryName: string;
  priceVnd: number;
  imageUrl?: string;
  score: number;
}

@Injectable()
export class NosqlLabService implements OnModuleInit, OnModuleDestroy {
  private neo4jDriver: Driver | null = null;
  private cassandraClient: CassandraClient | null = null;

  constructor(
    @Inject(REDIS_KV_STORE)
    private readonly redisStore: RedisKeyValueStorePort,
    @Inject(PRODUCTS_REPOSITORY)
    private readonly productsRepository: ProductsRepositoryPort,
    @InjectConnection()
    private readonly mongoConnection: Connection,
    @Inject(RedisKeyValueService)
    private readonly rateLimiter: RedisKeyValueService,
    @Inject(ProviderEmailTransport)
    private readonly emailTransport: ProviderEmailTransport,
  ) {}

  async onModuleInit(): Promise<void> {
    await Promise.all([
      this.mongoConnection.collection('order_lookup_challenges').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.mongoConnection.collection('order_lookup_sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.mongoConnection.collection('order_lookup_sessions').createIndex({ tokenHash: 1 }, { unique: true }),
    ]);
  }

  private getNeo4jDriver(): Driver | null {
    if (this.neo4jDriver) return this.neo4jDriver;
    const env = loadEnvironment();
    try {
      this.neo4jDriver = neo4j.driver(
        env.neo4jUri ?? 'bolt://127.0.0.1:7687',
        neo4j.auth.basic(
          env.neo4jUsername ?? 'neo4j',
          env.neo4jPassword ?? 'handmade_dev_password',
        ),
        { connectionTimeout: 2000 },
      );
      return this.neo4jDriver;
    } catch {
      return null;
    }
  }

  private async getCassandraClient(): Promise<CassandraClient | null> {
    if (this.cassandraClient) return this.cassandraClient;
    const env = loadEnvironment();
    try {
      const client = new CassandraClient({
        contactPoints: env.cassandraContactPoints ?? ['127.0.0.1:9042'],
        localDataCenter: env.cassandraLocalDatacenter ?? 'datacenter1',
        socketOptions: { connectTimeout: 2000, readTimeout: 2000 },
      });
      await client.connect();
      this.cassandraClient = client;
      return client;
    } catch {
      return null;
    }
  }

  private classifyRedisKey(key: string): RedisKeySnapshot['group'] {
    if (key.startsWith('cart:')) return 'cart';
    if (key.startsWith('cache:')) return 'cache';
    if (key.startsWith('leaderboard:')) return 'leaderboard';
    if (key.startsWith('flashsale:')) return 'flashsale';
    return 'other';
  }

  async getLeaderboard(limit = 6): Promise<{
    redisKey: string;
    items: LeaderboardItemDto[];
  }> {
    const safeLimit = Math.min(Math.max(1, limit), 12);
    const { items: allProducts } = await this.productsRepository.findMany({
      sort: 'popular',
      page: 1,
      limit: 48,
    });
    const bySlug = new Map(allProducts.map((p) => [p.slug, p]));

    let ranked = (await this.redisStore.zrevrangeWithScores?.(LEADERBOARD_KEY, safeLimit)) ?? [];

    if (ranked.length === 0 && allProducts.length > 0 && this.redisStore.zincrby) {
      for (const product of allProducts.slice(0, 10)) {
        const baseScore = Math.max(12, product.ratingCount + (product.featured ? 40 : 10));
        await this.redisStore.zincrby(LEADERBOARD_KEY, baseScore, product.slug);
      }
      ranked = (await this.redisStore.zrevrangeWithScores?.(LEADERBOARD_KEY, safeLimit)) ?? [];
    }

    const items: LeaderboardItemDto[] = [];
    for (const entry of ranked) {
      const product = bySlug.get(entry.member);
      if (!product) continue;
      items.push({
        rank: items.length + 1,
        slug: product.slug,
        name: product.name,
        categoryName: product.categoryName,
        priceVnd: product.priceVnd,
        imageUrl: product.imageUrl,
        score: Math.round(entry.score),
      });
      if (items.length >= safeLimit) break;
    }

    return { redisKey: LEADERBOARD_KEY, items };
  }

  async bumpLeaderboard(productSlug: string, delta = 1): Promise<{
    productSlug: string;
    score: number;
  }> {
    if (!productSlug.trim()) {
      throw new BadRequestException('productSlug là bắt buộc');
    }
    const safeDelta = Math.min(Math.max(1, Math.round(delta)), 20);
    const score =
      (await this.redisStore.zincrby?.(LEADERBOARD_KEY, safeDelta, productSlug.trim())) ??
      safeDelta;
    return { productSlug: productSlug.trim(), score };
  }

  async getFlashSale(): Promise<{
    engine: string;
    items: FlashSaleItemDto[];
  }> {
    const { items: allProducts } = await this.productsRepository.findMany({
      sort: 'popular',
      page: 1,
      limit: 48,
    });
    const bySlug = new Map(allProducts.map((p) => [p.slug, p]));
    const deals: FlashSaleItemDto[] = [];

    for (const cfg of FLASH_SALE_CONFIGS) {
      const product = bySlug.get(cfg.slug);
      if (!product) continue;
      const redisKey = `flashsale:slot:${cfg.slug}`;
      const counter = (await this.redisStore.initCounterIfMissing?.(
        redisKey,
        cfg.totalSlots,
        FLASH_SALE_TTL_SECONDS,
      )) ?? { value: cfg.totalSlots, ttlSeconds: FLASH_SALE_TTL_SECONDS };
      const salePriceVnd =
        Math.round((product.priceVnd * (100 - cfg.discountPercent)) / 100 / 1000) * 1000;
      deals.push({
        slug: product.slug,
        name: product.name,
        categoryName: product.categoryName,
        imageUrl: product.imageUrl,
        originalPriceVnd: product.priceVnd,
        salePriceVnd,
        discountPercent: cfg.discountPercent,
        totalSlots: cfg.totalSlots,
        remainingSlots: counter.value,
        ttlSeconds: counter.ttlSeconds,
        redisKey,
      });
    }

    return { engine: 'redis-atomic-decr', items: deals };
  }

  async claimFlashSale(slug: string, actorId?: string): Promise<{
    claimed: boolean;
    slug: string;
    remainingSlots: number;
    ttlSeconds: number;
    salePriceVnd: number;
    redisKey: string;
  }> {
    const cfg = FLASH_SALE_CONFIGS.find((item) => item.slug === slug);
    if (!cfg) {
      throw new BadRequestException('Sản phẩm không nằm trong khung giờ Flash Sale');
    }
    const product = await this.productsRepository.findBySlug(slug);
    if (!product) {
      throw new BadRequestException('Không tìm thấy sản phẩm Flash Sale');
    }

    if (actorId && actorId.trim()) {
      const claimGuardKey = `flashsale:claimed:${slug}:${actorId.trim()}`;
      await this.redisStore.initCounterIfMissing?.(claimGuardKey, 1, FLASH_SALE_TTL_SECONDS);
      const guard = await this.redisStore.decrIfPositive?.(claimGuardKey);
      if (guard && !guard.ok) {
        throw new ConflictException('Bạn đã giữ suất ưu đãi cho sản phẩm này rồi');
      }
    }

    const redisKey = `flashsale:slot:${slug}`;
    await this.redisStore.initCounterIfMissing?.(
      redisKey,
      cfg.totalSlots,
      FLASH_SALE_TTL_SECONDS,
    );

    const decrRes = (await this.redisStore.decrIfPositive?.(redisKey)) ?? {
      ok: true,
      remaining: Math.max(0, cfg.totalSlots - 1),
      ttlSeconds: FLASH_SALE_TTL_SECONDS,
    };

    if (!decrRes.ok) {
      throw new ConflictException('Đã hết suất Flash Sale cho sản phẩm này (Redis atomic = 0)');
    }

    await this.redisStore.zincrby?.(LEADERBOARD_KEY, 5, slug);

    const salePriceVnd =
      Math.round((product.priceVnd * (100 - cfg.discountPercent)) / 100 / 1000) * 1000;

    return {
      claimed: true,
      slug,
      remainingSlots: decrRes.remaining,
      ttlSeconds: decrRes.ttlSeconds,
      salePriceVnd,
      redisKey,
    };
  }

  async flushRedisProductCache(): Promise<{ deletedCount: number }> {
    const cacheKeys = await this.redisStore.listKeys('cache:');
    for (const entry of cacheKeys) {
      await this.redisStore.del(entry.key);
    }
    return { deletedCount: cacheKeys.length };
  }

  async resetFlashSaleSlot(
    slug: string,
    slots?: number,
    ttlHours = 6,
  ): Promise<{ slug: string; redisKey: string; remainingSlots: number; ttlSeconds: number }> {
    const cfg = FLASH_SALE_CONFIGS.find((item) => item.slug === slug);
    if (!cfg) {
      throw new BadRequestException('Sản phẩm không thuộc danh sách Flash Sale');
    }
    const targetSlots = Math.min(Math.max(1, Math.round(slots ?? cfg.totalSlots)), 200);
    const ttlSeconds = Math.min(Math.max(1, Math.round(ttlHours)), 48) * 3600;
    const redisKey = `flashsale:slot:${slug}`;
    await this.redisStore.del(redisKey);
    const state = (await this.redisStore.initCounterIfMissing?.(
      redisKey,
      targetSlots,
      ttlSeconds,
    )) ?? { value: targetSlots, ttlSeconds };
    return {
      slug,
      redisKey,
      remainingSlots: state.value,
      ttlSeconds: state.ttlSeconds,
    };
  }

  async getWishlist(actorId: string) {
    const safeActor = actorId.trim() || 'guest-default';
    const key = `wishlist:${safeActor}`;
    const stored = await this.redisStore.getJson<string[]>(key);
    const slugs = stored?.data ?? [];
    const { items: allProducts } = await this.productsRepository.findMany({
      sort: 'popular',
      page: 1,
      limit: 48,
    });
    const bySlug = new Map(allProducts.map((p) => [p.slug, p]));
    const items = slugs.map((s) => bySlug.get(s)).filter((p): p is NonNullable<typeof p> => Boolean(p));
    return { redisKey: key, slugs, items };
  }

  async toggleWishlist(actorId: string, productSlug: string) {
    const safeActor = actorId.trim() || 'guest-default';
    const slug = productSlug.trim();
    if (!slug) throw new BadRequestException('productSlug là bắt buộc');
    const key = `wishlist:${safeActor}`;
    const stored = await this.redisStore.getJson<string[]>(key);
    const current = new Set(stored?.data ?? []);
    let wishlisted = false;
    if (current.has(slug)) {
      current.delete(slug);
      wishlisted = false;
    } else {
      current.add(slug);
      wishlisted = true;
      await this.redisStore.zincrby?.(LEADERBOARD_KEY, 2, slug);
    }
    const slugs = Array.from(current);
    await this.redisStore.setJson(key, slugs, 30 * 24 * 3600);
    return { redisKey: key, wishlisted, slugs, count: slugs.length };
  }

  private lookupHash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  private lookupOtpHash(orderCode: string, email: string, otp: string): string {
    const pepper = loadEnvironment().jwtSecret ?? 'may-va-len-development-only';
    return this.lookupHash(`${orderCode.toUpperCase()}\0${email.toLowerCase()}\0${otp}\0${pepper}`);
  }

  private async limitLookup(key: string, max: number): Promise<void> {
    const { count } = await this.rateLimiter.incrementWindow(`order-lookup:${this.lookupHash(key)}`, 15 * 60);
    if (count > max) throw new HttpException('Vui lòng thử lại sau', HttpStatus.TOO_MANY_REQUESTS);
  }

  async requestOrderLookup(orderCode: string, email: string, ip: string) {
    const code = orderCode.trim().toUpperCase();
    const contact = email.trim().toLowerCase();
    await this.limitLookup(`request:ip:${ip}`, 30);
    await this.limitLookup(`request:${ip}:${code}:${contact}`, 5);
    const generic = { message: 'Nếu thông tin phù hợp, mã xác thực đã được gửi đến email đặt hàng.' };
    const doc = await this.mongoConnection.collection('don_hang').findOne({
      orderCode: { $regex: new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });
    if (!doc || String(doc['customerEmail'] ?? '').toLowerCase() !== contact) return generic;
    if (loadEnvironment().emailProvider === 'console' && process.env.NODE_ENV !== 'test') {
      throw new ServiceUnavailableException('Chưa cấu hình dịch vụ gửi email. Vui lòng đăng nhập để xem đơn của bạn hoặc liên hệ cửa hàng.');
    }
    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const id = this.lookupHash(`${code}\0${contact}`);
    await this.mongoConnection.collection('order_lookup_challenges').replaceOne({ _id: id as never }, {
      _id: id as never, orderCode: code, email: contact,
      otpHash: this.lookupOtpHash(code, contact, otp), attempts: 0,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }, { upsert: true });
    try {
      await this.emailTransport.send({
        to: contact, subject: `Mã xác thực đơn ${code} · Mây & Len`,
        text: `Mã xác thực tra cứu đơn ${code}: ${otp}. Mã có hiệu lực 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.`,
        html: `<p>Mã xác thực tra cứu đơn ${code}: <strong>${otp}</strong>.</p><p>Mã có hiệu lực 10 phút.</p>`,
      });
    } catch {
      await this.mongoConnection.collection('order_lookup_challenges').deleteOne({ _id: id as never });
      throw new ServiceUnavailableException('Không gửi được mã xác thực. Vui lòng thử lại sau.');
    }
    return generic;
  }

  async verifyOrderLookup(orderCode: string, email: string, otp: string, ip: string) {
    const code = orderCode.trim().toUpperCase();
    const contact = email.trim().toLowerCase();
    await this.limitLookup(`verify:ip:${ip}`, 30);
    await this.limitLookup(`verify:${ip}:${code}:${contact}`, 8);
    const id = this.lookupHash(`${code}\0${contact}`);
    const challenge = await this.mongoConnection.collection('order_lookup_challenges').findOneAndUpdate(
      { _id: id as never, expiresAt: { $gt: new Date() }, attempts: { $lt: 5 } },
      { $inc: { attempts: 1 } }, { returnDocument: 'before' },
    );
    const expected = Buffer.from(this.lookupOtpHash(code, contact, otp), 'hex');
    const actual = Buffer.from(String(challenge?.['otpHash'] ?? ''), 'hex');
    if (!challenge || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      throw new UnauthorizedException('Mã xác thực không hợp lệ hoặc đã hết hạn');
    }
    const consumed = await this.mongoConnection.collection('order_lookup_challenges').findOneAndDelete({
      _id: id as never, otpHash: challenge['otpHash'],
    });
    if (!consumed) throw new UnauthorizedException('Mã xác thực không hợp lệ hoặc đã hết hạn');
    const token = randomBytes(32).toString('base64url');
    await this.mongoConnection.collection('order_lookup_sessions').insertOne({
      tokenHash: this.lookupHash(token), orderCode: code, expiresAt: new Date(Date.now() + 15 * 60_000),
    });
    return { token, expiresInSeconds: 15 * 60 };
  }

  async trackOrderPublic(orderCode: string, token?: string) {
    const code = orderCode.trim();
    if (!code) throw new BadRequestException('Vui lòng nhập mã đơn hàng');
    if (!token || token.length > 256) throw new UnauthorizedException('Cần xác thực trước khi tra cứu');
    const session = await this.mongoConnection.collection('order_lookup_sessions').findOne({
      tokenHash: this.lookupHash(token), orderCode: code.toUpperCase(), expiresAt: { $gt: new Date() },
    });
    if (!session) throw new UnauthorizedException('Phiên tra cứu đã hết hạn');
    const ordersCol = this.mongoConnection.collection('don_hang');
    const doc = await ordersCol.findOne({
      orderCode: { $regex: new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
    });
    if (!doc) throw new NotFoundException('Không tìm thấy đơn hàng');
    return {
      orderCode: String(doc['orderCode']),
      status: String(doc['status'] ?? 'PENDING'),
      paymentMethod: String(doc['paymentMethod'] ?? 'COD'),
      codStatus: String(doc['codStatus'] ?? 'NOT_APPLICABLE'),
      shipping: doc['shipping'] ? {
        carrierName: String((doc['shipping'] as Record<string, unknown>)['carrierName'] ?? ''),
        serviceName: String((doc['shipping'] as Record<string, unknown>)['serviceName'] ?? ''),
        trackingNumber: String((doc['shipping'] as Record<string, unknown>)['trackingNumber'] ?? ''),
        estimatedDeliveryDate: String((doc['shipping'] as Record<string, unknown>)['estimatedDeliveryDate'] ?? ''),
        deliveryAttempts: Number((doc['shipping'] as Record<string, unknown>)['deliveryAttempts'] ?? 0),
        lastDeliveryFailureReason: String((doc['shipping'] as Record<string, unknown>)['lastDeliveryFailureReason'] ?? ''),
        trackingEvents: Array.isArray((doc['shipping'] as Record<string, unknown>)['trackingEvents'])
          ? ((doc['shipping'] as Record<string, unknown>)['trackingEvents'] as Array<Record<string, unknown>>)
            .slice(-50).map((event) => ({ status: String(event['status'] ?? ''),
              time: String(event['time'] ?? ''), description: String(event['description'] ?? '') }))
          : [],
      } : null,
      totalVnd: Number(doc['totalVnd'] ?? 0),
      createdAt: doc['createdAt'] ? new Date(doc['createdAt'] as string | Date).toISOString() : new Date().toISOString(),
      recipientCity: String((doc['shippingAddress'] as Record<string, unknown> | undefined)?.['city'] ?? 'Việt Nam'),
      craftingAssignedTo: doc['craftingAssignedTo'] ? { artisanName: (doc['craftingAssignedTo'] as Record<string, unknown>)['artisanName'] } : null,
      statusHistory: Array.isArray(doc['statusHistory']) ? (doc['statusHistory'] as Array<Record<string, unknown>>).map((entry) => ({ status: entry['status'], timestamp: entry['timestamp'] })) : [],
      items: Array.isArray(doc['items'])
        ? (doc['items'] as Array<Record<string, unknown>>).map((it) => ({
            productName: String(it['productName'] ?? it['name'] ?? 'Sản phẩm Mây & Len'),
            productSlug: String(it['productSlug'] ?? ''),
            quantity: Number(it['quantity'] ?? 1),
            unitPriceVnd: Number(it['unitPriceVnd'] ?? 0),
            variantLabel: String(it['variantLabel'] ?? ''),
          }))
        : [],
    };
  }

  async getAdminDashboard() {
    const [{ items: allProducts }, ordersCol, usersCol] = await Promise.all([
      this.productsRepository.findMany({ sort: 'popular', page: 1, limit: 48 }),
      Promise.resolve(this.mongoConnection.collection('don_hang')),
      Promise.resolve(this.mongoConnection.collection('nguoi_dung')),
    ]);

    const [orders, totalUsers] = await Promise.all([
      ordersCol.find().sort({ createdAt: -1 }).limit(200).toArray(),
      usersCol.countDocuments(),
    ]);

    let totalRevenueVnd = 0;
    let pendingOrdersCount = 0;
    const statusMap = new Map<string, number>();
    const monthMap = new Map<string, { month: string; revenueVnd: number; orderCount: number }>();

    for (const o of orders) {
      const status = String(o['status'] ?? 'PENDING');
      const total = Number(o['totalVnd'] ?? 0);
      statusMap.set(status, (statusMap.get(status) ?? 0) + 1);
      if (status === 'PENDING') pendingOrdersCount += 1;
      if (status !== 'CANCELLED') {
        totalRevenueVnd += total;
      }
      const created = o['createdAt'] ? new Date(o['createdAt'] as string | Date) : new Date();
      const monthKey = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
      const mEntry = monthMap.get(monthKey) ?? { month: monthKey, revenueVnd: 0, orderCount: 0 };
      if (status !== 'CANCELLED') mEntry.revenueVnd += total;
      mEntry.orderCount += 1;
      monthMap.set(monthKey, mEntry);
    }

    const monthlyRevenue = Array.from(monthMap.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-6);

    const statusDistribution = [
      'PENDING',
      'CONFIRMED',
      'CRAFTING',
      'PACKAGING',
      'SHIPPING',
      'COMPLETED',
      'CANCELLED',
    ].map((status) => ({
      status,
      count: statusMap.get(status) ?? 0,
    }));

    const lowDyeLotAlerts: LowDyeLotAlert[] = [];
    for (const prod of allProducts) {
      const detail = await this.productsRepository.findBySlug(prod.slug);
      if (!detail) continue;
      for (const variant of detail.variants) {
        if (variant.stock <= 20) {
          lowDyeLotAlerts.push({
            productSlug: detail.slug,
            productName: detail.name,
            sku: variant.sku,
            color: variant.color,
            dyeLot: variant.dyeLot ?? 'Lô chuẩn',
            stock: variant.stock,
          });
        }
      }
    }
    lowDyeLotAlerts.sort((a, b) => a.stock - b.stock);

    return {
      kpis: {
        totalRevenueVnd,
        totalOrders: orders.length,
        totalProducts: allProducts.length,
        totalUsers,
        pendingOrdersCount,
        lowStockAlertsCount: lowDyeLotAlerts.length,
      },
      monthlyRevenue,
      statusDistribution,
      recentOrders: orders.slice(0, 6).map((o) => ({
        orderCode: String(o['orderCode'] ?? ''),
        customerName: String(
          (o['shippingAddress'] as Record<string, unknown> | undefined)?.['recipientName'] ??
            'Khách hàng',
        ),
        city: String(
          (o['shippingAddress'] as Record<string, unknown> | undefined)?.['city'] ?? '',
        ),
        totalVnd: Number(o['totalVnd'] ?? 0),
        status: String(o['status'] ?? 'PENDING'),
        paymentMethod: String(o['paymentMethod'] ?? 'COD'),
        createdAt: o['createdAt']
          ? new Date(o['createdAt'] as string | Date).toISOString()
          : new Date().toISOString(),
      })),
      lowDyeLotAlerts: lowDyeLotAlerts.slice(0, 6),
    };
  }

  async listUsersSummary() {
    const usersCol = this.mongoConnection.collection('nguoi_dung');
    const docs = await usersCol
      .find({}, { projection: { passwordHash: 0 } })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();
    return docs.map((u) => ({
      id: String(u['_id']),
      fullName: String(u['fullName'] ?? u['email'] ?? 'Khách hàng'),
      email: String(u['email'] ?? ''),
      role: String(u['role'] ?? 'customer'),
      phone: u['phone'] ? String(u['phone']) : '',
      createdAt: u['createdAt']
        ? new Date(u['createdAt'] as string | Date).toISOString()
        : new Date().toISOString(),
    }));
  }

  async updateUserRole(userId: string, role: string, actorId: string) {
    if (!['customer', 'artisan', 'delivery', 'order_staff', 'stock_staff'].includes(role)) {
      throw new BadRequestException('Vai trò không hợp lệ');
    }
    const usersCol = this.mongoConnection.collection('nguoi_dung');
    const filter = Types.ObjectId.isValid(userId)
      ? { _id: new Types.ObjectId(userId) }
      : { _id: userId as unknown as Types.ObjectId };
    const session = await this.mongoConnection.startSession();
    try {
      return await session.withTransaction(async () => {
        const existing = await usersCol.findOne(filter, { session });
        if (!existing) throw new NotFoundException('Không tìm thấy tài khoản người dùng');
        const beforeRole = String(existing['role'] ?? 'customer');
        if (beforeRole === 'admin' || beforeRole === 'owner') {
          throw new ForbiddenException('Không thể hạ quyền quản trị viên; cần quy trình chuyển giao chủ shop riêng');
        }
        if (beforeRole === role) return { id: userId, role, updated: false };
        const changed = await usersCol.updateOne({ ...filter, role: beforeRole },
          { $set: { role }, $inc: { tokenVersion: 1 } }, { session });
        if (changed.modifiedCount !== 1) throw new ConflictException('Vai trò đã thay đổi, hãy tải lại');
        await this.mongoConnection.collection('auth_refresh_sessions').updateMany(
          { userId, revokedAt: { $exists: false } }, { $set: { revokedAt: new Date() } }, { session });
        await this.mongoConnection.collection('business_audit').insertOne({
          action: 'USER_ROLE_CHANGED', actorId, targetType: 'user', targetId: userId,
          before: { role: beforeRole }, after: { role }, reason: 'Thay đổi vai trò từ quản trị', at: new Date(),
        }, { session });
        return { id: userId, role, updated: true };
      });
    } finally {
      await session.endSession();
    }
  }

  async getOverview(): Promise<{
    generatedAt: string;
    redis: {
      totalKeys: number;
      keys: RedisKeySnapshot[];
      leaderboard: LeaderboardItemDto[];
    };
    neo4j: {
      engine: 'neo4j' | 'mongodb-fallback';
      nodes: GraphNodeSnapshot[];
      edges: GraphEdgeSnapshot[];
    };
    cassandra: {
      engine: 'cassandra' | 'empty';
      totalEvents: number;
      actionCounts: Record<string, number>;
      recentEvents: CassandraEventSnapshot[];
    };
    mongodb: {
      totalProducts: number;
      lowDyeLotAlerts: LowDyeLotAlert[];
      categoryBreakdown: Array<{
        categorySlug: string;
        categoryName: string;
        productCount: number;
        totalStock: number;
      }>;
    };
  }> {
    // Ensure leaderboard & flashsale keys exist so Redis inspector always has rich live keys
    const [leaderboardRes] = await Promise.all([
      this.getLeaderboard(6),
      this.getFlashSale(),
    ]);

    // 1. Redis live keys across all prefixes
    const rawKeys = await this.redisStore.listKeys('');
    const redisKeys: RedisKeySnapshot[] = rawKeys
      .map((item) => ({
        key: item.key,
        ttlSeconds: item.ttlSeconds,
        group: this.classifyRedisKey(item.key),
      }))
      .sort((a, b) => a.group.localeCompare(b.group) || a.key.localeCompare(b.key))
      .slice(0, 40);

    // 2. MongoDB products + Low Dye-Lot Alerts + Category breakdown
    const { items: allProducts } = await this.productsRepository.findMany({
      sort: 'popular',
      page: 1,
      limit: 48,
    });

    const catMap = new Map<
      string,
      { categorySlug: string; categoryName: string; productCount: number; totalStock: number }
    >();
    const lowDyeLotAlerts: LowDyeLotAlert[] = [];

    for (const prod of allProducts) {
      const current = catMap.get(prod.categorySlug) ?? {
        categorySlug: prod.categorySlug,
        categoryName: prod.categoryName,
        productCount: 0,
        totalStock: 0,
      };
      current.productCount += 1;
      current.totalStock += prod.stock;
      catMap.set(prod.categorySlug, current);

      const detail = await this.productsRepository.findBySlug(prod.slug);
      if (detail) {
        for (const variant of detail.variants) {
          if (variant.stock <= 20) {
            lowDyeLotAlerts.push({
              productSlug: detail.slug,
              productName: detail.name,
              sku: variant.sku,
              color: variant.color,
              dyeLot: variant.dyeLot ?? 'Lô chuẩn',
              stock: variant.stock,
            });
          }
        }
      }
    }
    lowDyeLotAlerts.sort((a, b) => a.stock - b.stock);

    // 3. Neo4j live graph nodes & edges
    const neo4jGraph = await this.fetchNeo4jGraph(allProducts);

    // 4. Cassandra live activity stream
    const cassandraData = await this.fetchCassandraStream();

    return {
      generatedAt: new Date().toISOString(),
      redis: {
        totalKeys: redisKeys.length,
        keys: redisKeys,
        leaderboard: leaderboardRes.items,
      },
      neo4j: neo4jGraph,
      cassandra: cassandraData,
      mongodb: {
        totalProducts: allProducts.length,
        lowDyeLotAlerts: lowDyeLotAlerts.slice(0, 12),
        categoryBreakdown: Array.from(catMap.values()),
      },
    };
  }

  private async fetchNeo4jGraph(
    fallbackProducts: Array<{ slug: string; name: string; categorySlug: string; categoryName: string }>,
  ): Promise<{
    engine: 'neo4j' | 'mongodb-fallback';
    nodes: GraphNodeSnapshot[];
    edges: GraphEdgeSnapshot[];
  }> {
    const driver = this.getNeo4jDriver();
    if (driver) {
      const session = driver.session();
      try {
        const result = await session.run(
          `
          MATCH (a)-[r]->(b)
          RETURN labels(a)[0] AS aType, properties(a) AS aProps,
                 type(r) AS relType,
                 labels(b)[0] AS bType, properties(b) AS bProps
          LIMIT 65
          `,
        );

        const nodeMap = new Map<string, GraphNodeSnapshot>();
        const edges: GraphEdgeSnapshot[] = [];

        const registerNode = (rawType: string, props: Record<string, unknown>): string => {
          const type: GraphNodeSnapshot['type'] =
            rawType === 'Category' ? 'Category' : rawType === 'User' ? 'User' : 'Product';
          const keyVal = String(props['slug'] ?? props['id'] ?? props['name'] ?? 'unknown');
          const id = `${type}:${keyVal}`;
          if (!nodeMap.has(id)) {
            nodeMap.set(id, {
              id,
              label: String(props['name'] ?? keyVal),
              type,
              meta: props['categoryName'] ? String(props['categoryName']) : undefined,
            });
          }
          return id;
        };

        for (const record of result.records) {
          const srcId = registerNode(
            String(record.get('aType')),
            record.get('aProps') as Record<string, unknown>,
          );
          const dstId = registerNode(
            String(record.get('bType')),
            record.get('bProps') as Record<string, unknown>,
          );
          edges.push({
            source: srcId,
            target: dstId,
            type: String(record.get('relType')),
          });
        }

        if (nodeMap.size > 0) {
          return {
            engine: 'neo4j',
            nodes: Array.from(nodeMap.values()),
            edges,
          };
        }
      } catch {
        // fallback below
      } finally {
        await session.close();
      }
    }

    // Fallback graph constructed from MongoDB catalog relationships
    const nodeMap = new Map<string, GraphNodeSnapshot>();
    const edges: GraphEdgeSnapshot[] = [];
    for (const p of fallbackProducts.slice(0, 12)) {
      const cId = `Category:${p.categorySlug}`;
      const pId = `Product:${p.slug}`;
      if (!nodeMap.has(cId)) {
        nodeMap.set(cId, { id: cId, label: p.categoryName, type: 'Category' });
      }
      nodeMap.set(pId, { id: pId, label: p.name, type: 'Product', meta: p.categoryName });
      edges.push({ source: pId, target: cId, type: 'BELONGS_TO' });
    }
    return {
      engine: 'mongodb-fallback',
      nodes: Array.from(nodeMap.values()),
      edges,
    };
  }

  private async fetchCassandraStream(): Promise<{
    engine: 'cassandra' | 'empty';
    totalEvents: number;
    actionCounts: Record<string, number>;
    recentEvents: CassandraEventSnapshot[];
  }> {
    const client = await this.getCassandraClient();
    if (!client) {
      return { engine: 'empty', totalEvents: 0, actionCounts: {}, recentEvents: [] };
    }
    try {
      const result = await client.execute(
        `SELECT actor_id, day_bucket, occurred_at, action_type, product_slug, search_query
         FROM ${CASSANDRA_KEYSPACE}.${CASSANDRA_ACTIVITY_TABLE}
         LIMIT 50`,
      );
      const events: CassandraEventSnapshot[] = result.rows
        .map((row) => ({
          actorId: String(row.get('actor_id')),
          dayBucket: String(row.get('day_bucket')),
          occurredAt: new Date(row.get('occurred_at') as Date).toISOString(),
          actionType: String(row.get('action_type')),
          productSlug: row.get('product_slug') ? String(row.get('product_slug')) : null,
          searchQuery: row.get('search_query') ? String(row.get('search_query')) : null,
        }))
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));

      const actionCounts: Record<string, number> = {};
      for (const ev of events) {
        actionCounts[ev.actionType] = (actionCounts[ev.actionType] ?? 0) + 1;
      }

      return {
        engine: 'cassandra',
        totalEvents: events.length,
        actionCounts,
        recentEvents: events.slice(0, 25),
      };
    } catch {
      return { engine: 'empty', totalEvents: 0, actionCounts: {}, recentEvents: [] };
    }
  }

  async getPendingCounts(): Promise<{ orders: number; craft: number; delivery: number; returns: number; support: number }> {
    const [orders, craft, delivery, returns, support] = await Promise.all([
      this.mongoConnection.collection('don_hang').countDocuments({ status: 'PENDING' }),
      this.mongoConnection.collection('custom_requests').countDocuments({ status: { $in: ['REQUESTED', 'DEPOSIT_PENDING'] } }),
      this.mongoConnection.collection('don_hang').countDocuments({ status: 'PACKAGING', 'deliveryAssignedTo.driverId': { $exists: false } }),
      this.mongoConnection.collection('return_requests').countDocuments({ status: { $in: ['REQUESTED', 'APPROVED', 'RECEIVED'] } }),
      this.mongoConnection.collection('phieu_ho_tro').countDocuments({ status: { $in: ['OPEN', 'IN_PROGRESS'] } }),
    ]);
    return { orders, craft, delivery, returns, support };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.neo4jDriver) {
      await this.neo4jDriver.close().catch(() => undefined);
    }
    if (this.cassandraClient) {
      await this.cassandraClient.shutdown().catch(() => undefined);
    }
  }
}
