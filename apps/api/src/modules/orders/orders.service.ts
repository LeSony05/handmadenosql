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
  OrderPreviewInputSchema,
  UpdateOrderStatusInputSchema,
  UpdateCodStatusInputSchema,
  type CartItemSnapshot,
  type OrderAnalyticsResponse,
  type OrderDetail,
} from '@handmade/shared-types';
import {
  ShippingService,
} from '../shipping/shipping.service.js';
import { VouchersService } from '../vouchers/vouchers.module.js';
import { ORDERS_REPOSITORY, type OrdersRepositoryPort } from './orders.repository.js';
import { VnpayService } from './vnpay.service.js';
import { EmailService } from '../notifications/email.service.js';
import { renderEmail } from '../notifications/email-templates.js';
import { loadEnvironment } from '../../config/environment.js';
import { setRequestOrder } from '../../common/logging/request-context.js';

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

export function allocateLineDiscounts(items: CartItemSnapshot[], discountVnd: number): void {
  const subtotal = items.reduce((sum, item) => sum + item.lineTotalVnd, 0);
  if (!Number.isSafeInteger(discountVnd) || discountVnd < 0 || discountVnd > subtotal) {
    throw new ConflictException('Số tiền giảm giá không hợp lệ');
  }
  if (subtotal === 0) {
    for (const item of items) { item.discountAllocatedVnd = 0; item.netLineTotalVnd = 0; }
    return;
  }
  const divisor = BigInt(subtotal);
  const allocations = items.map((item, index) => {
    const numerator = BigInt(discountVnd) * BigInt(item.lineTotalVnd);
    return { index, amount: Number(numerator / divisor), remainder: numerator % divisor };
  });
  let remaining = discountVnd - allocations.reduce((sum, line) => sum + line.amount, 0);
  for (const line of [...allocations].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1)) {
    if (remaining-- <= 0) break;
    line.amount++;
  }
  for (const line of allocations) {
    items[line.index]!.discountAllocatedVnd = line.amount;
    items[line.index]!.netLineTotalVnd = items[line.index]!.lineTotalVnd - line.amount;
  }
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
    @Optional() @Inject(VnpayService)
    private readonly vnpay?: VnpayService,
    @Optional() @Inject(ShippingService)
    private readonly shipping?: ShippingService,
    @Optional() @Inject(EmailService)
    private readonly email?: EmailService,
  ) {}

  private async notifyOrder(order: OrderDetail, kind: 'payment-update' | 'shipping-update', status: string) {
    if (!order.customerEmail || !this.email) return;
    const trackingUrl = new URL('/orders/track', loadEnvironment().webPublicUrl);
    trackingUrl.searchParams.set('code', order.orderCode);
    await this.email.enqueue(kind, { to: order.customerEmail,
      ...renderEmail(kind, { order, status, trackingUrl: trackingUrl.toString() }) }).catch((error) =>
      this.logger.warn(`Không thể đưa email đơn ${order.orderCode} vào outbox: ${(error as Error).message}`));
  }

  async notifyDeliveryUpdate(order: OrderDetail) {
    await this.notifyOrder(order, 'shipping-update', order.status);
  }

  async hasGuestIdempotency(guestSessionId: string, key: string): Promise<boolean> {
    return Boolean(await this.ordersRepository.findByIdempotency?.(`guest:${guestSessionId}`, key));
  }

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
    const idempotencyOwner = input.userId ?? (input.guestSessionId ? `guest:${input.guestSessionId}` : undefined);
    if (idempotencyKey && idempotencyOwner && this.ordersRepository.findByIdempotency) {
      const previous = await this.ordersRepository.findByIdempotency(idempotencyOwner, idempotencyKey);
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
    setRequestOrder(orderCode);
    const commit = async (session?: ClientSession): Promise<OrderDetail> => {
      const reservedItems: Array<{ slug: string; quantity: number; variantSku?: string }> = [];
      const snapshotItems: CartItemSnapshot[] = [];
      const authoritativeCosts = new Map<string, number | null>();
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
        authoritativeCosts.set(`${line.productSlug}:${matchedVariant?.sku ?? line.variantSku ?? `${authoritative.code}-STD`}`,
          matchedVariant?.averageCostVnd ?? authoritative.averageCostVnd ?? null);

        const reserved = await this.ordersRepository.reserveStockAtomically(
          line.productSlug,
          line.quantity,
          matchedVariant?.sku,
          session,
          { movementId: `${orderCode}:reserve:${snapshotItems.length}`, orderCode,
            actor: input.userId ?? input.guestSessionId ?? 'guest', reason: 'Giữ hàng khi tạo đơn', type: 'RESERVE' },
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
      const lotsByVariant = new Map<string, Set<string>>();
      for (const item of snapshotItems) {
        if (!item.dyeLot) continue;
        const key = `${item.productSlug}:${item.variantLabel}`;
        const lots = lotsByVariant.get(key) ?? new Set<string>();
        lots.add(item.dyeLot);
        lotsByVariant.set(key, lots);
      }
      if ([...lotsByVariant.values()].some((lots) => lots.size > 1) && !input.acceptMixedDyeLots) {
        throw new ConflictException('Đơn có len cùng màu từ nhiều lô nhuộm; cần xác nhận phối lô trước khi đặt');
      }
      const subtotalVnd = snapshotItems.reduce((sum, item) => sum + item.lineTotalVnd, 0);
      const shippingQuote = (this.shipping ?? new ShippingService()).quote(
        input.shippingAddress.city, input.shippingAddress.district ?? input.shippingAddress.ward, input.items, subtotalVnd, input.carrierCode,
      );
      const shippingFeeVnd = shippingQuote.feeVnd;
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
      discountVnd = Math.min(discountVnd, subtotalVnd);
      allocateLineDiscounts(snapshotItems, discountVnd);
      const totalVnd = Math.max(0, subtotalVnd - discountVnd + shippingFeeVnd);
      const nowIso = new Date().toISOString();

      const costSnapshots = snapshotItems.map((item) => {
        const source = authoritativeCosts.get(`${item.productSlug}:${item.variantSku}`) ?? null;
        return { variantSku: item.variantSku, unitCostVnd: source, quantity: item.quantity,
          totalCostVnd: source === null ? null : source * item.quantity };
      });

      return await this.ordersRepository.createOrder({
        orderCode,
        idempotencyKey,
        requestFingerprint,
        userId: input.userId,
        guestSessionId: input.guestSessionId,
        customerEmail: input.customerEmail,
        status: 'PENDING',
        paymentMethod: input.paymentMethod,
        paymentStatus: 'PENDING',
        paymentExpiresAt: input.paymentMethod === 'VNPAY_QR' ? new Date(Date.now() + 15 * 60_000).toISOString() : undefined,
        paymentEvents: [],
        shipping: { carrierCode: shippingQuote.carrierCode, carrierName: shippingQuote.carrierName,
          serviceName: shippingQuote.serviceName, estimatedDeliveryDate: shippingQuote.estimatedDeliveryDate,
          deliveryAttempts: 0 },
        codStatus: input.paymentMethod === 'COD' ? 'PENDING_COLLECTION' : 'NOT_APPLICABLE',
        codAmountVnd: input.paymentMethod === 'COD' ? totalVnd : 0,
        shippingAddress: input.shippingAddress,
        items: snapshotItems,
        costSnapshots,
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
      const restorations = await Promise.allSettled(reservedItems.map((item, index) =>
        this.ordersRepository.restoreStockAtomically(item.slug, item.quantity, item.variantSku, undefined,
          { movementId: `${orderCode}:compensate:${index}`, orderCode, actor: 'system',
            reason: 'Hoàn tác đặt hàng lỗi', type: 'RELEASE' }),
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
      if (idempotencyKey && idempotencyOwner && this.ordersRepository.findByIdempotency) {
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const previous = await this.ordersRepository.findByIdempotency(idempotencyOwner, idempotencyKey);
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

  async previewOrder(rawInput: unknown, userId: string) {
    const parsed = OrderPreviewInputSchema.safeParse(rawInput);
    if (!parsed.success) throw new BadRequestException({ message: 'Thông tin báo giá không hợp lệ',
      fieldErrors: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    if (input.paymentMethod === 'COD' && input.items.some((item) => item.customOptions &&
      Object.values(item.customOptions).some(Boolean))) throw new BadRequestException('Đơn cá nhân hóa yêu cầu VNPAY');
    const items: CartItemSnapshot[] = [];
    const quantities = new Map<string, number>();
    for (const line of input.items) {
      const product = await this.ordersRepository.getAuthoritativeProduct(line.productSlug);
      if (!product) throw new NotFoundException(`Sản phẩm ${line.productSlug} không tồn tại`);
      const variant = line.variantSku ? product.variants?.find((item) => item.sku === line.variantSku) : product.variants?.[0];
      if (line.variantSku && !variant && product.variants?.length) throw new ConflictException('Biến thể không còn khả dụng');
      const stockKey = `${line.productSlug}:${variant?.sku ?? ''}`;
      const requested = (quantities.get(stockKey) ?? 0) + line.quantity;
      quantities.set(stockKey, requested);
      if ((variant?.stock ?? product.stock) < requested || product.stock < requested) throw new ConflictException('Sản phẩm không đủ tồn kho');
      const unitPriceVnd = variant?.priceVnd ?? product.priceVnd;
      items.push({ productId: product.id, productSlug: line.productSlug, productCode: product.code,
        productName: product.name, productType: product.productType,
        variantSku: variant?.sku ?? line.variantSku ?? `${product.code}-STD`,
        variantLabel: variant ? `${variant.color} • ${variant.weightOrSize}` : 'Tiêu chuẩn',
        dyeLot: variant?.dyeLot, unitPriceVnd, quantity: line.quantity,
        lineTotalVnd: unitPriceVnd * line.quantity, visualTheme: product.visualTheme ?? 'coral',
        customOptions: line.customOptions });
    }
    const subtotalVnd = items.reduce((total, item) => total + item.lineTotalVnd, 0);
    let discountVnd = 0;
    if (input.voucherCode) {
      if (/^ML10[\da-f]{24}$/i.test(input.voucherCode)) {
        if (!await this.ordersRepository.hasReviewVoucher?.(userId, input.voucherCode)) throw new ConflictException('Voucher đánh giá không thuộc tài khoản hoặc đã dùng');
        discountVnd = Math.floor(subtotalVnd / 10);
      }
      else if (this.vouchersService) {
        const voucher = await this.vouchersService.validate(input.voucherCode, subtotalVnd);
        if (!voucher.valid) throw new ConflictException(voucher.message);
        discountVnd = voucher.discountVnd;
      }
    }
    const shipping = (this.shipping ?? new ShippingService()).quote(input.shippingAddress.city,
      input.shippingAddress.district ?? input.shippingAddress.ward, input.items, subtotalVnd, input.carrierCode);
    discountVnd = Math.min(discountVnd, subtotalVnd);
    allocateLineDiscounts(items, discountVnd);
    return { items, subtotalVnd, discountVnd, voucherCode: input.voucherCode,
      shippingFeeVnd: shipping.feeVnd, totalVnd: Math.max(0, subtotalVnd - discountVnd + shipping.feeVnd), shipping };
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
    const order = await this.ordersRepository.updateCraftingProgress(id, parsed.data, actor);
    await this.notifyOrder(order, 'shipping-update', 'Tiến độ chế tác đã cập nhật');
    return order;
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
      shipping: order.shipping,
      codStatus: order.codStatus,
      statusHistory: order.statusHistory ?? [],
      createdAt: order.createdAt,
    };
  }

  async cancelOrder(codeOrId: string, actorRole: 'customer' | 'admin' = 'customer', actorId?: string): Promise<OrderDetail> {
    const cancelled = await this.ordersRepository.markCancelledAndRestoreOnce(codeOrId,
      { actorRole, actor: actorId ? `${actorRole}:${actorId}` : actorRole });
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
      actorRole: authenticatedActor?.startsWith('artisan:') ? 'artisan' as const :
        authenticatedActor?.startsWith('order_staff:') ? 'order_staff' as const : 'admin' as const,
      note: parsed.data.note,
      craftingAssignedTo: parsed.data.craftingAssignedTo,
      trackingNumber: parsed.data.trackingNumber,
      estimatedDeliveryDate: parsed.data.estimatedDeliveryDate,
      carrierCode: parsed.data.carrierCode,
      deliveryFailureReason: parsed.data.deliveryFailureReason,
      redeliveryScheduledFor: parsed.data.redeliveryScheduledFor,
      redeliveryCustomerConfirmed: parsed.data.redeliveryCustomerConfirmed,
      redeliveryFeeVnd: parsed.data.redeliveryFeeVnd,
      restockReturnedItems: parsed.data.restockReturnedItems,
      returnReceivedConfirmed: parsed.data.returnReceivedConfirmed,
      returnReceiptNote: parsed.data.returnReceiptNote,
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
    if (['CRAFTING', 'SHIPPING', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED'].includes(updated.status)) {
      await this.notifyOrder(updated, 'shipping-update', updated.status);
    }
    return updated;
  }

  async updateCodStatus(codeOrId: string, rawInput: unknown, actorId?: string): Promise<OrderDetail> {
    const parsed = UpdateCodStatusInputSchema.safeParse(rawInput);
    if (!parsed.success || !this.ordersRepository.updateCodStatus) throw new BadRequestException('Trạng thái COD không hợp lệ');
    return this.ordersRepository.updateCodStatus(codeOrId, parsed.data, actorId);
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

  async recordVnpayPayment(id: string, amount: number, transactionNo: string, successful: boolean,
    meta: { source?: 'IPN' | 'QUERYDR'; responseCode?: string; transactionStatus?: string; bankCode?: string; payDate?: string } = {}) {
    const order = await this.ordersRepository.findByCodeOrId(id);
    if (!order || order.paymentMethod !== 'VNPAY_QR') return '01';
    if (this.ordersRepository.applyVnpayResult) {
      const code = await this.ordersRepository.applyVnpayResult(id, amount, {
      source: meta.source ?? 'IPN', transactionNo, successful, responseCode: meta.responseCode,
      transactionStatus: meta.transactionStatus, bankCode: meta.bankCode, payDate: meta.payDate,
      });
      if (code === '00' && successful) await this.notifyOrder(await this.getOrder(id), 'payment-update', 'PAID');
      return code;
    }
    return '99';
  }

  async verifyVnpayReturn(query: Record<string, unknown>) {
    const notification = this.vnpay?.verifyNotification(query);
    if (!notification) return { verified: false, successful: false, orderCode: null, status: null, paymentStatus: null };
    const order = await this.ordersRepository.findByCodeOrId(notification.id);
    if (!order || order.totalVnd * 100 !== notification.amount) return { verified: false, successful: false, orderCode: null, status: null, paymentStatus: null };
    return { verified: true, successful: notification.successful, orderCode: order.orderCode,
      status: order.status, paymentStatus: order.paymentStatus ?? 'PENDING' };
  }

  async reconcilePayment(codeOrId: string, ipAddress = '127.0.0.1') {
    const order = await this.getOrder(codeOrId);
    if (order.paymentMethod !== 'VNPAY_QR') throw new BadRequestException('Đơn hàng không dùng VNPAY');
    if (order.paymentStatus !== 'PENDING' || order.status !== 'PENDING') return { orderCode: order.orderCode, status: order.paymentStatus ?? 'PENDING', source: 'QUERYDR' };
    if (!this.vnpay) throw new BadRequestException('VNPAY chưa được cấu hình');
    const result = await this.vnpay.queryTransaction(order, ipAddress);
    if (result.state === 'PAID' || result.state === 'FAILED') {
      await this.recordVnpayPayment(order.id, result.amount, result.transactionNo, result.state === 'PAID', {
        source: 'QUERYDR', responseCode: result.responseCode, transactionStatus: result.transactionStatus,
        bankCode: result.bankCode, payDate: result.payDate,
      });
    } else if (result.state === 'NOT_FOUND' && order.paymentExpiresAt && new Date(order.paymentExpiresAt).getTime() + 2 * 60_000 < Date.now()) {
      const expired = await this.ordersRepository.expireVnpayOnce?.(order.id);
      if (expired) await this.notifyOrder(expired, 'payment-update', 'EXPIRED');
    } else if (result.state === 'UNKNOWN') {
      throw new BadRequestException('VNPAY chưa trả kết quả đối soát tin cậy');
    }
    const updated = await this.getOrder(order.id);
    return { orderCode: updated.orderCode, status: updated.paymentStatus ?? 'PENDING', source: updated.paymentStatus === 'EXPIRED' ? 'EXPIRY' : 'QUERYDR' };
  }

  async expireUnpaidVnpay(): Promise<{ scanned: number; expired: number }> {
    if (!this.ordersRepository.findExpiredVnpay || !this.vnpay?.isAvailable()) return { scanned: 0, expired: 0 };
    const orders = await this.ordersRepository.findExpiredVnpay(new Date(), 5);
    let expired = 0;
    for (const order of orders) {
      try {
        const result = await this.reconcilePayment(order.id);
        if (result.status === 'EXPIRED') expired++;
      } catch (error) {
        this.logger.warn(`Đối soát đơn VNPAY ${order.orderCode} chưa chắc chắn: ${(error as Error).message}`);
      }
    }
    return { scanned: orders.length, expired };
  }
}
