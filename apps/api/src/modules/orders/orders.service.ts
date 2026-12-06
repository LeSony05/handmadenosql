import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type { ClientSession } from 'mongoose';
import {
  CreateOrderInputSchema,
  CraftingProgressSchema,
  IdempotencyKeySchema,
  UpdateOrderStatusInputSchema,
  type CartItemSnapshot,
  type OrderAnalyticsResponse,
  type OrderDetail,
} from '@handmade/shared-types';
import {
  FREE_SHIPPING_THRESHOLD_VND,
  STANDARD_SHIPPING_FEE_VND,
} from '../carts/carts.service.js';
import { VouchersService } from '../vouchers/vouchers.module.js';
import { ORDERS_REPOSITORY, type OrdersRepositoryPort } from './orders.repository.js';

export const ORDER_SIDE_EFFECTS_PORT = Symbol('ORDER_SIDE_EFFECTS_PORT');

export interface OrderSideEffectsPort {
  onOrderCommitted(order: OrderDetail, guestSessionId?: string): Promise<void>;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  constructor(
    @Inject(ORDERS_REPOSITORY)
    private readonly ordersRepository: OrdersRepositoryPort,
    @Optional()
    @Inject(ORDER_SIDE_EFFECTS_PORT)
    private readonly sideEffects?: OrderSideEffectsPort,
    @Optional()
    @Inject(VouchersService)
    private readonly vouchersService?: VouchersService,
  ) {}

  async placeOrder(rawInput: unknown, rawIdempotencyKey?: string): Promise<OrderDetail> {
    const parsed = CreateOrderInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException({
        message: parsed.error.issues[0]?.message ?? 'Thông tin đặt hàng không hợp lệ',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }

    const input = parsed.data;
    const keyResult = rawIdempotencyKey === undefined ? null : IdempotencyKeySchema.safeParse(rawIdempotencyKey);
    if (keyResult && !keyResult.success) throw new BadRequestException('Idempotency-Key phải là UUID v4');
    const idempotencyKey = keyResult?.success ? keyResult.data : undefined;
    const requestFingerprint = createHash('sha256').update(stableJson(input)).digest('hex');
    if (idempotencyKey && input.userId && this.ordersRepository.findByIdempotency) {
      const previous = await this.ordersRepository.findByIdempotency(input.userId, idempotencyKey);
      if (previous) {
        if (previous.requestFingerprint !== requestFingerprint) throw new ConflictException('Idempotency-Key đã dùng cho yêu cầu khác');
        return previous;
      }
    }
    const hasCustomization = input.items.some((item) => item.customOptions &&
      Object.values(item.customOptions).some((value) => typeof value === 'string' && value.trim().length > 0));
    if (hasCustomization && input.paymentMethod === 'COD') {
      throw new BadRequestException('Đơn hàng cá nhân hóa yêu cầu thanh toán trước qua VNPAY');
    }
    const isReviewVoucher = Boolean(input.voucherCode && /^ML10[\da-f]{24}$/i.test(input.voucherCode));
    const orderCode = `ML-${randomUUID().toUpperCase()}`;
    const commit = async (session?: ClientSession): Promise<OrderDetail> => {
      const reservedItems: Array<{ slug: string; quantity: number; variantSku?: string }> = [];
      const snapshotItems: CartItemSnapshot[] = [];
      let claimedVoucher = false;
      let claimedPublicVoucher = false;
      try {
      for (const line of input.items) {
        const authoritative = await this.ordersRepository.getAuthoritativeProduct(
          line.productSlug, session,
        );
        if (!authoritative) {
          throw new NotFoundException(`Sản phẩm "${line.productSlug}" không tồn tại`);
        }

        const matchedVariant = line.variantSku
          ? authoritative.variants?.find((v) => v.sku === line.variantSku)
          : authoritative.variants?.[0];
        if (line.variantSku && !matchedVariant && (
          authoritative.variants?.length ||
          ![`${authoritative.code}-STD`, `${authoritative.code}-DEFAULT`].includes(line.variantSku)
        )) {
          throw new ConflictException(`Biến thể "${line.variantSku}" không còn khả dụng`);
        }

        const reserved = await this.ordersRepository.reserveStockAtomically(
          line.productSlug,
          line.quantity,
          matchedVariant?.sku,
          session,
        );
        if (!reserved) {
          throw new ConflictException(
            `Sản phẩm "${authoritative.name}" không đủ tồn kho cho số lượng ${line.quantity}`,
          );
        }

        reservedItems.push({
          slug: line.productSlug,
          quantity: line.quantity,
          variantSku: matchedVariant?.sku,
        });

        const unitPriceVnd = matchedVariant?.priceVnd ?? authoritative.priceVnd;
        snapshotItems.push({
          productId: authoritative.id,
          productSlug: line.productSlug,
          productCode: authoritative.code,
          productName: authoritative.name,
          productType: authoritative.productType,
          variantSku: matchedVariant?.sku ?? line.variantSku ?? `${authoritative.code}-STD`,
          variantLabel: matchedVariant
            ? `${matchedVariant.color} • ${matchedVariant.weightOrSize}`
            : (line.variantSku ?? 'Tiêu chuẩn'),
          dyeLot: matchedVariant?.dyeLot,
          unitPriceVnd,
          quantity: line.quantity,
          lineTotalVnd: unitPriceVnd * line.quantity,
          visualTheme: authoritative.visualTheme ?? 'coral',
          ...(line.customOptions ? { customOptions: line.customOptions } : {}),
        });
      }
      const subtotalVnd = snapshotItems.reduce((sum, item) => sum + item.lineTotalVnd, 0);
      const shippingFeeVnd =
        subtotalVnd >= FREE_SHIPPING_THRESHOLD_VND ? 0 : STANDARD_SHIPPING_FEE_VND;
      let discountVnd = 0;
      if (input.voucherCode) {
        if (isReviewVoucher) {
          claimedVoucher = Boolean(input.userId &&
            await this.ordersRepository.claimVoucher?.(input.userId, input.voucherCode, orderCode, session));
          if (!claimedVoucher) throw new ConflictException('Voucher không còn hiệu lực hoặc không thuộc tài khoản này');
          discountVnd = Math.floor(subtotalVnd / 10);
        } else if (this.vouchersService) {
          const check = await this.vouchersService.validate(input.voucherCode, subtotalVnd, session);
          if (!check.valid) throw new ConflictException(check.message);
          claimedPublicVoucher = Boolean(input.userId &&
            await this.vouchersService.claim(input.voucherCode, input.userId, orderCode, subtotalVnd, session));
          if (!claimedPublicVoucher) throw new ConflictException('Mã giảm giá đã hết lượt hoặc không còn hiệu lực');
          discountVnd = check.discountVnd;
        }
      }
      const totalVnd = Math.max(0, subtotalVnd - discountVnd + shippingFeeVnd);
      const nowIso = new Date().toISOString();

      return await this.ordersRepository.createOrder({
        orderCode,
        idempotencyKey,
        requestFingerprint,
        userId: input.userId,
        customerEmail: input.customerEmail,
        status: 'PENDING',
        paymentMethod: input.paymentMethod,
        paymentStatus: 'PENDING',
        shippingAddress: input.shippingAddress,
        items: snapshotItems,
        subtotalVnd,
        discountVnd,
        voucherCode: input.voucherCode,
        shippingFeeVnd,
        totalVnd,
        inventoryRestored: false,
        statusHistory: [
          {
            status: 'PENDING',
            timestamp: nowIso,
            actor: 'system',
            note:
              input.paymentMethod === 'VNPAY_QR'
                ? 'Khách đặt đơn chờ thanh toán VNPAY QR'
                : 'Khách đặt đơn COD chờ xác nhận',
          },
        ],
        createdAt: nowIso,
      }, session);
    } catch (error) {
      if (session) throw error;
      const restorations = await Promise.allSettled(reservedItems.map((item) =>
        this.ordersRepository.restoreStockAtomically(item.slug, item.quantity, item.variantSku),
      ));
      if (claimedVoucher && input.voucherCode) {
        try {
          await this.ordersRepository.releaseVoucher?.(input.voucherCode, orderCode);
        } catch (releaseError) {
          restorations.push({ status: 'rejected', reason: releaseError });
        }
      }
      if (claimedPublicVoucher && input.voucherCode && this.vouchersService) {
        try {
          await this.vouchersService.release(input.voucherCode, orderCode);
        } catch (releaseError) {
          restorations.push({ status: 'rejected', reason: releaseError });
        }
      }
      const failures = restorations.flatMap((result) =>
        result.status === 'rejected' ? [result.reason] : [],
      );
      if (failures.length) {
        this.logger.error(`Hoàn tác checkout thất bại cho đơn ${orderCode}: ${failures.length} thao tác`);
        throw new AggregateError([error, ...failures], 'Không thể hoàn toàn bộ tồn kho sau lỗi đặt hàng');
      }
      throw error;
    }
    };

    let committedOrder: OrderDetail;
    try {
      committedOrder = this.ordersRepository.withTransaction
        ? await this.ordersRepository.withTransaction(commit)
        : await commit();
    } catch (error) {
      if (idempotencyKey && input.userId && this.ordersRepository.findByIdempotency) {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const previous = await this.ordersRepository.findByIdempotency(input.userId, idempotencyKey);
          if (previous) {
            if (previous.requestFingerprint !== requestFingerprint) throw new ConflictException('Idempotency-Key đã dùng cho yêu cầu khác');
            return previous;
          }
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      throw error;
    }

    // Best-effort secondary updates (Redis cart cleanup, Cassandra log, Neo4j PURCHASED edge)
    // Must NEVER invalidate a committed MongoDB order
    if (this.sideEffects) {
      try {
        await this.sideEffects.onOrderCommitted(committedOrder, input.guestSessionId);
      } catch {
        // non-blocking by architectural constraint
      }
    }

    return committedOrder;
  }

  async listOrders(userId?: string): Promise<{ items: OrderDetail[] }> {
    const items = await this.ordersRepository.findAll(userId);
    return { items };
  }

  async listArtisanOrders(id: string) {
    return { items: await this.ordersRepository.findByArtisan?.(id) ?? [] };
  }

  async updateCraftingProgress(id: string, body: unknown, actor: string) {
    const parsed = CraftingProgressSchema.safeParse(body);
    if (!parsed.success || !this.ordersRepository.updateCraftingProgress) {
      throw new BadRequestException('Thông tin tiến độ không hợp lệ');
    }
    return this.ordersRepository.updateCraftingProgress(id, parsed.data, actor);
  }

  async getOrder(codeOrId: string): Promise<OrderDetail> {
    const found = await this.ordersRepository.findByCodeOrId(codeOrId);
    if (!found) {
      throw new NotFoundException(`Không tìm thấy đơn hàng "${codeOrId}"`);
    }
    return found;
  }

  async getOrderTracking(codeOrId: string) {
    const order = await this.getOrder(codeOrId);
    return {
      orderCode: order.orderCode,
      status: order.status,
      paymentMethod: order.paymentMethod,
      craftingAssignedTo: order.craftingAssignedTo,
      trackingNumber: order.trackingNumber,
      statusHistory: order.statusHistory ?? [],
      createdAt: order.createdAt,
    };
  }

  async cancelOrder(codeOrId: string, actorRole: 'customer' | 'admin' = 'customer'): Promise<OrderDetail> {
    const cancelled = await this.ordersRepository.markCancelledAndRestoreOnce(codeOrId, { actorRole, actor: actorRole });
    if (!cancelled) {
      throw new NotFoundException(`Không tìm thấy đơn hàng "${codeOrId}"`);
    }
    return cancelled;
  }

  async updateOrderStatus(
    codeOrId: string,
    rawInput: unknown,
    authenticatedActor?: string,
  ): Promise<OrderDetail> {
    const parsed = UpdateOrderStatusInputSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new BadRequestException('Trạng thái đơn hàng không hợp lệ');
    }

    const meta = {
      actor: authenticatedActor ?? parsed.data.actor ?? 'admin',
      actorRole: authenticatedActor?.startsWith('artisan:') ? 'artisan' as const : 'admin' as const,
      note: parsed.data.note,
      craftingAssignedTo: parsed.data.craftingAssignedTo,
      trackingNumber: parsed.data.trackingNumber,
    };

    if (parsed.data.status === 'CANCELLED') {
      const cancelled = await this.ordersRepository.markCancelledAndRestoreOnce(codeOrId, meta);
      if (!cancelled) {
        throw new NotFoundException(`Không tìm thấy đơn hàng "${codeOrId}"`);
      }
      return cancelled;
    }

    const updated = await this.ordersRepository.updateStatus(codeOrId, parsed.data.status, meta);
    if (!updated) {
      throw new NotFoundException(`Không tìm thấy đơn hàng "${codeOrId}"`);
    }
    return updated;
  }

  async getAnalytics(year?: number, quarter?: number): Promise<OrderAnalyticsResponse> {
    if (this.ordersRepository.getAnalytics) {
      return this.ordersRepository.getAnalytics(year, quarter);
    }
    return {
      monthlyRevenue: [],
      topYarns: [],
      customOrderRatio: [],
    };
  }

  async recordVnpayPayment(id: string, amount: number, transactionNo: string, successful: boolean) {
    const order = await this.ordersRepository.findByCodeOrId(id);
    if (!order || order.paymentMethod !== 'VNPAY_QR') return '01';
    if (amount !== order.totalVnd * 100) return '04';
    if (order.status !== 'PENDING' || order.paymentStatus !== 'PENDING') return '02';
    if (!this.ordersRepository.recordVnpayPayment) return '99';
    return (await this.ordersRepository.recordVnpayPayment(id, transactionNo, successful)) ? '00' : '02';
  }
}
