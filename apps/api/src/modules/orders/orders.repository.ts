import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, type ClientSession, type Connection, type FilterQuery, type Model } from 'mongoose';
import type {
  CraftingAssignment,
  CraftingProgress,
  OrderAnalyticsResponse,
  OrderDetail,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentEvent,
  CarrierCode,
  CodStatus,
  ProductType,
  ProductVariant,
  VisualTheme,
} from '@handmade/shared-types';
import { ORDER_TRANSITIONS as allowedTransitions } from '@handmade/shared-types';
import { VouchersService } from '../vouchers/vouchers.module.js';
import { Product, type ProductDocument } from '../products/product.schema.js';
import { Order, type OrderDocument } from './order.schema.js';
import { Review, type ReviewDocument } from '../reviews/review.schema.js';
import { REDIS_KV_STORE, type RedisKeyValueStorePort } from '../../database/redis/redis-kv.service.js';

export const ORDERS_REPOSITORY = Symbol('ORDERS_REPOSITORY');

export interface AuthoritativeProductSnapshot {
  id: string;
  code: string;
  name: string;
  productType?: ProductType;
  priceVnd: number;
  stock: number;
  visualTheme?: VisualTheme;
  variants?: ProductVariant[];
}

export interface UpdateOrderStatusMeta {
  actor?: string;
  actorRole?: 'customer' | 'admin' | 'artisan';
  note?: string;
  craftingAssignedTo?: CraftingAssignment;
  trackingNumber?: string;
  estimatedDeliveryDate?: string;
  carrierCode?: CarrierCode;
  deliveryFailureReason?: string;
  restockReturnedItems?: boolean;
}

export interface OrdersRepositoryPort {
  getAuthoritativeProduct(slug: string, session?: ClientSession): Promise<AuthoritativeProductSnapshot | null>;
  reserveStockAtomically(slug: string, quantity: number, variantSku?: string, session?: ClientSession): Promise<boolean>;
  restoreStockAtomically(slug: string, quantity: number, variantSku?: string, session?: ClientSession): Promise<void>;
  createOrder(order: Omit<OrderDetail, 'id'>, session?: ClientSession): Promise<OrderDetail>;
  findByCodeOrId(codeOrId: string): Promise<OrderDetail | null>;
  findByIdempotency?(userId: string, key: string): Promise<OrderDetail | null>;
  withTransaction?<T>(work: (session?: ClientSession) => Promise<T>): Promise<T>;
  findAll(userId?: string): Promise<OrderDetail[]>;
  markCancelledAndRestoreOnce(codeOrId: string, meta?: UpdateOrderStatusMeta, session?: ClientSession): Promise<OrderDetail | null>;
  updateStatus(
    codeOrId: string,
    status: OrderStatus,
    meta?: UpdateOrderStatusMeta,
  ): Promise<OrderDetail | null>;
  getAnalytics?(year?: number, quarter?: number): Promise<OrderAnalyticsResponse>;
  applyVnpayResult?(id: string, amount: number, event: Omit<PaymentEvent, 'receivedAt' | 'result'> & { successful: boolean }): Promise<'00' | '01' | '02' | '04'>;
  findExpiredVnpay?(now: Date, limit: number): Promise<OrderDetail[]>;
  expireVnpayOnce?(id: string): Promise<OrderDetail | null>;
  updateCodStatus?(id: string, status: Exclude<CodStatus, 'NOT_APPLICABLE' | 'PENDING_COLLECTION'>, note?: string): Promise<OrderDetail>;
  findByArtisan?(id: string): Promise<OrderDetail[]>;
  updateCraftingProgress?(id: string, progress: CraftingProgress, actor: string): Promise<OrderDetail>;
  claimVoucher?(userId: string, voucherCode: string, orderCode: string, session?: ClientSession): Promise<boolean>;
  releaseVoucher?(voucherCode: string, orderCode: string, session?: ClientSession): Promise<void>;
  hasReviewVoucher?(userId: string, voucherCode: string): Promise<boolean>;
  cancelPaidForRefund?(id: string, session?: ClientSession): Promise<OrderDetail>;
  restockReturnedOnce?(id: string, items: Array<{ productSlug: string; quantity: number }>, session?: ClientSession): Promise<OrderDetail>;
}

export function toOrderDetail(doc: Order & { _id: unknown }): OrderDetail {
  return {
    id: String(doc._id),
    orderCode: doc.orderCode,
    idempotencyKey: doc.idempotencyKey,
    requestFingerprint: doc.requestFingerprint,
    userId: doc.userId,
    customerEmail: doc.customerEmail,
    status: doc.status,
    paymentMethod: doc.paymentMethod === 'VNPAY_QR' ? 'VNPAY_QR' : 'COD',
    paymentStatus: doc.paymentStatus ?? (doc.status === 'COMPLETED' && doc.paymentMethod !== 'VNPAY_QR'
      ? 'PAID' : undefined),
    paymentExpiresAt: doc.paymentExpiresAt ? new Date(doc.paymentExpiresAt).toISOString() : undefined,
    paymentBankCode: doc.paymentBankCode,
    paymentPayDate: doc.paymentPayDate,
    paymentResponseCode: doc.paymentResponseCode,
    paymentTransactionNo: doc.paymentTransactionNo,
    paymentEvents: doc.paymentEvents ?? [],
    shippingAddress: doc.shippingAddress,
    shipping: doc.shipping,
    deliveryAssignedTo: doc.deliveryAssignedTo,
    codStatus: doc.codStatus ?? (doc.paymentMethod === 'COD' ? 'PENDING_COLLECTION' : 'NOT_APPLICABLE'),
    codCollectedAt: doc.codCollectedAt ? new Date(doc.codCollectedAt).toISOString() : undefined,
    codRemittedAt: doc.codRemittedAt ? new Date(doc.codRemittedAt).toISOString() : undefined,
    codAmountVnd: doc.codAmountVnd ?? (doc.paymentMethod === 'COD' ? doc.totalVnd : 0),
    items: doc.items,
    subtotalVnd: Math.trunc(doc.subtotalVnd),
    discountVnd: doc.discountVnd,
    voucherCode: doc.voucherCode,
    shippingFeeVnd: Math.trunc(doc.shippingFeeVnd),
    totalVnd: Math.trunc(doc.totalVnd),
    inventoryRestored: Boolean(doc.inventoryRestored),
    statusHistory: Array.isArray(doc.statusHistory) ? doc.statusHistory : [],
    craftingAssignedTo: doc.craftingAssignedTo,
    trackingNumber: doc.trackingNumber,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : new Date().toISOString(),
  };
}

@Injectable()
export class MongooseOrdersRepository implements OrdersRepositoryPort {
  private readonly logger = new Logger(MongooseOrdersRepository.name);
  constructor(
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @Inject(REDIS_KV_STORE)
    private readonly cache: RedisKeyValueStorePort,
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
    @InjectConnection()
    private readonly connection: Connection,
    @Inject(VouchersService)
    private readonly vouchersService: VouchersService,
  ) {}

  private async invalidateProduct(slug: string) {
    await this.cache.del(`cache:product:${slug}`).catch(() => undefined);
  }

  async getAuthoritativeProduct(slug: string, session?: ClientSession): Promise<AuthoritativeProductSnapshot | null> {
    const doc = await this.productModel.findOne({ slug, status: { $nin: ['draft', 'archived'] } }).session(session ?? null).lean().exec();
    if (!doc) return null;
    return {
      id: String(doc._id),
      code: doc.code,
      name: doc.name,
      productType: doc.productType,
      priceVnd: Math.trunc(doc.priceVnd),
      stock: Math.trunc(doc.stock),
      visualTheme: doc.visualTheme,
      variants: Array.isArray(doc.variants) ? doc.variants : [],
    };
  }

  async reserveStockAtomically(
    slug: string,
    quantity: number,
    variantSku?: string,
    session?: ClientSession,
  ): Promise<boolean> {
    if (variantSku) {
      const updatedVariant = await this.productModel
        .findOneAndUpdate(
          {
            slug,
            status: { $nin: ['draft', 'archived'] },
            stock: { $gte: quantity },
            variants: {
              $elemMatch: {
                sku: variantSku,
                stock: { $gte: quantity },
              },
            },
          },
          {
            $inc: {
              stock: -quantity,
              'variants.$.stock': -quantity,
            },
          },
          { new: true, session },
        )
        .lean()
        .exec();
      if (updatedVariant) await this.invalidateProduct(slug);
      return Boolean(updatedVariant);
    }

    const updated = await this.productModel
      .findOneAndUpdate(
        {
          slug,
          status: { $nin: ['draft', 'archived'] },
          stock: { $gte: quantity },
          'variants.0': { $exists: false },
        },
        { $inc: { stock: -quantity } },
        { new: true, session },
      )
      .lean()
      .exec();

    if (updated) await this.invalidateProduct(slug);
    return Boolean(updated);
  }

  async restoreStockAtomically(
    slug: string,
    quantity: number,
    variantSku?: string,
    session?: ClientSession,
  ): Promise<void> {
    if (variantSku) {
      const restoredVariant = await this.productModel
        .findOneAndUpdate(
          { slug, 'variants.sku': variantSku },
          { $inc: { stock: quantity, 'variants.$.stock': quantity } },
          { session },
        )
        .lean()
        .exec();
      if (restoredVariant) {
        await this.invalidateProduct(slug);
        return;
      }
    }

    await this.productModel
      .findOneAndUpdate({ slug }, { $inc: { stock: quantity } }, { session })
      .lean()
      .exec();
    await this.invalidateProduct(slug);
  }

  async createOrder(order: Omit<OrderDetail, 'id'>, session?: ClientSession): Promise<OrderDetail> {
    const [created] = await this.orderModel.create([order], { session });
    if (!created) throw new Error('Không thể tạo đơn hàng');
    return toOrderDetail(created.toObject() as Order & { _id: unknown });
  }

  async findByIdempotency(userId: string, key: string): Promise<OrderDetail | null> {
    const doc = await this.orderModel.findOne({ userId, idempotencyKey: key }).lean().exec();
    return doc ? toOrderDetail(doc as Order & { _id: unknown }) : null;
  }

  async withTransaction<T>(work: (session?: ClientSession) => Promise<T>): Promise<T> {
    const db = this.connection.db;
    if (!db) throw new Error('MongoDB chưa sẵn sàng');
    const hello = await db.admin().command({ hello: 1 });
    if (!hello.setName) {
      this.logger.warn('MongoDB không có replica set; checkout dùng hoàn tác từng bước');
      return work();
    }
    const session = await this.connection.startSession();
    try {
      const result = await session.withTransaction(() => work(session));
      if (result === undefined) throw new Error('Giao dịch đơn hàng không trả về kết quả');
      return result;
    } finally {
      await session.endSession();
    }
  }

  async claimVoucher(userId: string, voucherCode: string, orderCode: string, session?: ClientSession): Promise<boolean> {
    const result = await this.reviewModel.updateOne(
      { _id: voucherCode.slice(4), userId, voucherOrderCode: { $exists: false } },
      { $set: { voucherOrderCode: orderCode } },
      { session },
    ).exec();
    return result.modifiedCount === 1;
  }

  async releaseVoucher(voucherCode: string, orderCode: string, session?: ClientSession): Promise<void> {
    await this.reviewModel.updateOne(
      { _id: voucherCode.slice(4), voucherOrderCode: orderCode },
      { $unset: { voucherOrderCode: true } },
      { session },
    ).exec();
  }

  async hasReviewVoucher(userId: string, voucherCode: string): Promise<boolean> {
    return Boolean(await this.reviewModel.exists({ _id: voucherCode.slice(4), userId,
      voucherOrderCode: { $exists: false } }));
  }

  async cancelPaidForRefund(id: string, outerSession?: ClientSession): Promise<OrderDetail> {
    const execute = async (session?: ClientSession) => {
      const existing = await this.orderModel.findOne({ _id: id, paymentMethod: 'VNPAY_QR', paymentStatus: 'PAID',
        status: { $in: ['PENDING', 'CONFIRMED'] }, inventoryRestored: { $ne: true } }).session(session ?? null).lean().exec();
      if (!existing) throw new ConflictException('Đơn không đủ điều kiện hủy và hoàn tiền');
      const updated = await this.orderModel.findOneAndUpdate({ _id: id, status: existing.status, inventoryRestored: { $ne: true } },
        { $set: { status: 'CANCELLED', inventoryRestored: true }, $push: { statusHistory: {
          status: 'CANCELLED', timestamp: new Date().toISOString(), actor: 'customer',
          note: 'Khách yêu cầu hủy đơn đã thanh toán; chờ hoàn tiền',
        } } }, { new: true, session }).lean().exec();
      if (!updated) throw new ConflictException('Đơn đã được cập nhật');
      await this.restoreVnpayOrder(updated as Order & { _id: unknown }, session);
      return toOrderDetail(updated as Order & { _id: unknown });
    };
    return outerSession ? execute(outerSession) : this.withTransaction(execute);
  }

  async restockReturnedOnce(id: string, items: Array<{ productSlug: string; quantity: number }>, outerSession?: ClientSession): Promise<OrderDetail> {
    const execute = async (session?: ClientSession) => {
      const existing = await this.orderModel.findOne({ _id: id, status: { $in: ['DELIVERED', 'COMPLETED'] },
        inventoryRestored: { $ne: true } }).session(session ?? null).lean().exec();
      if (!existing) throw new ConflictException('Đơn đã nhập kho hoặc không thể nhập kho');
      if (existing.items.some((item) => item.customOptions && Object.values(item.customOptions).some(Boolean))) {
        throw new ConflictException('Hàng cá nhân hóa không thể nhập lại kho bán mới');
      }
      const updated = await this.orderModel.findOneAndUpdate({ _id: id, inventoryRestored: { $ne: true } },
        { $set: { inventoryRestored: true }, $push: { statusHistory: {
          status: existing.status, timestamp: new Date().toISOString(), actor: 'admin', note: 'Đã nhận hàng hoàn và nhập lại kho',
        } } }, { new: true, session }).lean().exec();
      if (!updated) throw new ConflictException('Đơn đã được cập nhật');
      for (const line of items) {
        const item = updated.items.find((candidate) => candidate.productSlug === line.productSlug);
        if (!item || line.quantity > item.quantity) throw new ConflictException('Số lượng hoàn không hợp lệ');
        await this.restoreStockAtomically(item.productSlug, line.quantity, item.variantSku, session);
      }
      return toOrderDetail(updated as Order & { _id: unknown });
    };
    return outerSession ? execute(outerSession) : this.withTransaction(execute);
  }

  private buildFilter(codeOrId: string): FilterQuery<OrderDocument> {
    return isValidObjectId(codeOrId)
      ? { $or: [{ _id: codeOrId }, { orderCode: codeOrId }] }
      : { orderCode: codeOrId };
  }

  async findByCodeOrId(codeOrId: string): Promise<OrderDetail | null> {
    const doc = await this.orderModel.findOne(this.buildFilter(codeOrId)).lean().exec();
    return doc ? toOrderDetail(doc as Order & { _id: unknown }) : null;
  }

  async findAll(userId?: string): Promise<OrderDetail[]> {
    const filter: FilterQuery<OrderDocument> = userId ? { userId } : {};
    const docs = await this.orderModel.find(filter).sort({ createdAt: -1 }).lean().exec();
    return docs.map((doc) => toOrderDetail(doc as Order & { _id: unknown }));
  }

  private async restoreVnpayOrder(order: Order & { _id: unknown }, session?: ClientSession): Promise<void> {
    for (const item of order.items) {
      await this.restoreStockAtomically(item.productSlug, item.quantity, item.variantSku, session);
    }
    if (order.voucherCode) {
      if (/^ML10[\da-f]{24}$/i.test(order.voucherCode)) {
        await this.releaseVoucher(order.voucherCode, order.orderCode, session);
      } else {
        await this.vouchersService.release(order.voucherCode, order.orderCode, session);
      }
    }
  }

  async applyVnpayResult(id: string, amount: number, event: Omit<PaymentEvent, 'receivedAt' | 'result'> & { successful: boolean }): Promise<'00' | '01' | '02' | '04'> {
    return this.withTransaction(async (session) => {
      const existing = await this.orderModel.findById(id).session(session ?? null).lean().exec();
      if (!existing || existing.paymentMethod !== 'VNPAY_QR') return '01';
      const receivedAt = new Date().toISOString();
      const eventBase = { ...event, successful: undefined, receivedAt, amount };
      if (amount !== existing.totalVnd * 100) {
        await this.orderModel.updateOne({ _id: id }, { $push: { paymentEvents: { ...eventBase, result: 'INVALID_AMOUNT' } } }, { session });
        return '04';
      }
      if (existing.status !== 'PENDING' || existing.paymentStatus !== 'PENDING') {
        await this.orderModel.updateOne({ _id: id }, { $push: { paymentEvents: { ...eventBase, result: 'DUPLICATE' } } }, { session });
        return '02';
      }
      const nextStatus = event.successful ? 'CONFIRMED' : 'CANCELLED';
      const updated = await this.orderModel.findOneAndUpdate(
        { _id: id, status: 'PENDING', paymentStatus: 'PENDING', inventoryRestored: { $ne: true } },
        { $set: {
          status: nextStatus,
          paymentStatus: event.successful ? 'PAID' : 'FAILED',
          paymentTransactionNo: event.transactionNo,
          paymentBankCode: event.bankCode,
          paymentPayDate: event.payDate,
          paymentResponseCode: event.responseCode,
          ...(!event.successful ? { inventoryRestored: true } : {}),
        }, $push: {
          paymentEvents: { ...eventBase, result: 'APPLIED' },
          statusHistory: { status: nextStatus, timestamp: receivedAt, actor: 'vnpay',
            note: event.successful ? 'VNPAY xác nhận thanh toán' : 'VNPAY báo thanh toán thất bại; hoàn kho và voucher' },
        } },
        { new: true, session },
      ).lean().exec();
      if (!updated) return '02';
      if (!event.successful) await this.restoreVnpayOrder(updated as Order & { _id: unknown }, session);
      return '00';
    });
  }

  async findExpiredVnpay(now: Date, limit: number): Promise<OrderDetail[]> {
    const docs = await this.orderModel.find({ paymentMethod: 'VNPAY_QR', paymentStatus: 'PENDING', status: 'PENDING', paymentExpiresAt: { $lt: now } })
      .sort({ paymentExpiresAt: 1 }).limit(limit).lean().exec();
    return docs.map((doc) => toOrderDetail(doc as Order & { _id: unknown }));
  }

  async expireVnpayOnce(id: string): Promise<OrderDetail | null> {
    return this.withTransaction(async (session) => {
      const existing = await this.orderModel.findOne({ _id: id, paymentMethod: 'VNPAY_QR', paymentStatus: 'PENDING', status: 'PENDING', paymentExpiresAt: { $lt: new Date() }, inventoryRestored: { $ne: true } })
        .session(session ?? null).lean().exec();
      if (!existing) return null;
      const now = new Date().toISOString();
      const updated = await this.orderModel.findOneAndUpdate(
        { _id: id, paymentStatus: 'PENDING', status: 'PENDING', inventoryRestored: { $ne: true } },
        { $set: { paymentStatus: 'EXPIRED', status: 'CANCELLED', inventoryRestored: true },
          $push: {
            paymentEvents: { source: 'EXPIRY', receivedAt: now, result: 'APPLIED' },
            statusHistory: { status: 'CANCELLED', timestamp: now, actor: 'system', note: 'Đơn VNPAY hết hạn; hoàn kho và voucher' },
          } }, { new: true, session },
      ).lean().exec();
      if (!updated) return null;
      await this.restoreVnpayOrder(updated as Order & { _id: unknown }, session);
      return toOrderDetail(updated as Order & { _id: unknown });
    });
  }

  async findByArtisan(id: string): Promise<OrderDetail[]> {
    const orders = await this.orderModel.find({ 'craftingAssignedTo.artisanId': id })
      .sort({ createdAt: -1 }).lean().exec();
    return orders.map(toOrderDetail);
  }

  async updateCraftingProgress(id: string, progress: CraftingProgress, actor: string): Promise<OrderDetail> {
    const fields: Record<string, string> = {};
    if (progress.estimatedCompletionDate) fields['craftingAssignedTo.estimatedCompletionDate'] = progress.estimatedCompletionDate;
    if (progress.progressPhotoUrl) fields['craftingAssignedTo.progressPhotoUrl'] = progress.progressPhotoUrl;
    const updated = await this.orderModel.findOneAndUpdate(
      { _id: id, status: 'CRAFTING', 'craftingAssignedTo.artisanId': { $exists: true } },
      {
        ...(Object.keys(fields).length ? { $set: fields } : {}),
        $push: { statusHistory: {
          status: 'CRAFTING',
          timestamp: new Date().toISOString(),
          actor,
          note: progress.note || 'Cập nhật tiến độ chế tác',
        } },
      },
      { new: true },
    ).lean().exec();
    if (!updated) throw new ConflictException('Đơn hàng hiện không ở bước chế tác');
    return toOrderDetail(updated);
  }

  async markCancelledAndRestoreOnce(
    codeOrId: string,
    meta?: UpdateOrderStatusMeta,
    outerSession?: ClientSession,
  ): Promise<OrderDetail | null> {
    const execute = async (session?: ClientSession) => {
      const existing = await this.orderModel.findOne(this.buildFilter(codeOrId)).session(session ?? null).lean().exec();
      if (!existing) return null;
      if (!allowedTransitions[existing.status].includes('CANCELLED') ||
          (existing.status === 'CRAFTING' && meta?.actorRole !== 'admin')) {
        throw new ConflictException(`Không thể hủy đơn hàng ở trạng thái "${existing.status}"`);
      }
      if (existing.paymentMethod === 'VNPAY_QR' && existing.paymentStatus === 'PENDING') {
        throw new ConflictException('Cần chờ kết quả đối soát VNPAY trước khi hủy đơn');
      }
      if (existing.paymentMethod === 'VNPAY_QR' && existing.paymentStatus === 'PAID') {
        throw new ConflictException('Đơn đã thanh toán cần xử lý hoàn tiền trước khi hủy');
      }
      const updated = await this.orderModel.findOneAndUpdate(
        { _id: existing._id, status: existing.status, inventoryRestored: { $ne: true } },
        { $set: { status: 'CANCELLED', inventoryRestored: true },
          $push: { statusHistory: {
            status: 'CANCELLED', timestamp: new Date().toISOString(),
            actor: meta?.actor ?? 'customer', note: meta?.note ?? 'Hủy đơn và hoàn tồn kho',
          } } },
        { new: true, session },
      ).lean().exec();
      if (!updated) throw new ConflictException('Đơn hàng đã được hủy hoặc thay đổi trạng thái');
      for (const item of updated.items) {
        await this.restoreStockAtomically(item.productSlug, item.quantity, item.variantSku, session);
      }
      if (updated.voucherCode) {
        if (/^ML10[\da-f]{24}$/i.test(updated.voucherCode)) {
          await this.releaseVoucher(updated.voucherCode, updated.orderCode, session);
        } else {
          await this.vouchersService.release(updated.voucherCode, updated.orderCode, session);
        }
      }
      return toOrderDetail(updated as Order & { _id: unknown });
    };
    return outerSession ? execute(outerSession) : this.withTransaction(execute);
  }

  async updateStatus(
    codeOrId: string,
    status: OrderStatus,
    meta?: UpdateOrderStatusMeta,
  ): Promise<OrderDetail | null> {
    const existing = await this.orderModel.findOne(this.buildFilter(codeOrId)).lean().exec();
    if (!existing) return null;
    const requiresCrafting = existing.items.some((item) =>
      item.customOptions && Object.keys(item.customOptions).length > 0,
    );
    const allowed = allowedTransitions[existing.status];
    if (!allowed.includes(status) ||
        (existing.status === 'PENDING' && existing.paymentMethod === 'VNPAY_QR') ||
        (existing.status === 'CONFIRMED' && status === (requiresCrafting ? 'PACKAGING' : 'CRAFTING')) ||
        (existing.paymentMethod === 'VNPAY_QR' && existing.paymentStatus !== 'PAID' &&
          ['CONFIRMED', 'CRAFTING', 'SHIPPING'].includes(status))) {
      throw new ConflictException(`Không thể chuyển đơn từ ${existing.status} sang ${status}`);
    }
    if (status === 'CRAFTING' && !meta?.craftingAssignedTo) {
      throw new ConflictException('Cần gán thợ trước khi chuyển đơn sang chế tác');
    }
    if (status === 'SHIPPING' && !meta?.trackingNumber && !existing.shipping?.trackingNumber && !existing.trackingNumber) {
      throw new ConflictException('Cần mã vận đơn khi bàn giao cho đơn vị vận chuyển');
    }
    if (status === 'DELIVERY_FAILED' && !meta?.deliveryFailureReason) {
      throw new ConflictException('Cần ghi rõ lý do giao hàng thất bại');
    }
    if (status === 'RETURNED' && meta?.restockReturnedItems === undefined) {
      throw new ConflictException('Cần xác nhận có nhập lại hàng về kho hay không');
    }
    if (status === 'RETURNED' && meta?.restockReturnedItems && requiresCrafting) {
      throw new ConflictException('Hàng cá nhân hóa không thể nhập lại tồn kho bán mới');
    }
    const historyEntry: OrderStatusHistoryEntry = {
      status,
      timestamp: new Date().toISOString(),
      actor: meta?.actor ?? 'admin',
      note: meta?.note,
    };

    const setPayload: Record<string, unknown> = { status };
    if (status === 'SHIPPING') {
      setPayload.trackingNumber = meta?.trackingNumber ?? existing.shipping?.trackingNumber ?? existing.trackingNumber;
      setPayload.shipping = { ...existing.shipping, trackingNumber: setPayload.trackingNumber,
        carrierCode: meta?.carrierCode ?? existing.shipping?.carrierCode ?? 'STANDARD',
        carrierName: meta?.carrierCode === 'GHN' ? 'Giao Hàng Nhanh' : existing.shipping?.carrierName ?? 'Mây & Len',
        serviceName: meta?.carrierCode === 'GHN' ? 'GHN' : existing.shipping?.serviceName ?? 'Giao tiêu chuẩn',
        estimatedDeliveryDate: meta?.estimatedDeliveryDate ?? existing.shipping?.estimatedDeliveryDate,
        deliveryAttempts: (existing.shipping?.deliveryAttempts ?? 0) + 1 };
    }
    if (status === 'DELIVERY_FAILED') setPayload.shipping = { ...existing.shipping,
      deliveryAttempts: existing.shipping?.deliveryAttempts ?? 1,
      lastDeliveryFailureReason: meta?.deliveryFailureReason };
    if (status === 'DELIVERED') {
      setPayload.shipping = { ...existing.shipping, deliveredAt: new Date().toISOString() };
      if (existing.paymentMethod === 'COD' && existing.codStatus === 'PENDING_COLLECTION') {
        setPayload.codStatus = 'COLLECTED_BY_CARRIER';
        setPayload.codCollectedAt = new Date();
      }
    }
    if (status === 'RETURNED') {
      setPayload.shipping = { ...existing.shipping, returnedAt: new Date().toISOString() };
      if (existing.paymentMethod === 'COD' && existing.codStatus !== 'REMITTED_TO_SHOP') setPayload.codStatus = 'FAILED';
      if (meta?.restockReturnedItems) setPayload.inventoryRestored = true;
    }
    if (status === 'COMPLETED' && existing.paymentMethod === 'COD' && existing.codStatus !== 'REMITTED_TO_SHOP') {
      throw new ConflictException('Chưa đối soát tiền thu hộ COD về shop');
    }
    if (status === 'COMPLETED' && existing.paymentMethod === 'COD') setPayload.paymentStatus = 'PAID';
    if (meta?.craftingAssignedTo) {
      setPayload.craftingAssignedTo = meta.craftingAssignedTo;
    }

    const save = async (session?: ClientSession) => {
    const updated = await this.orderModel
      .findOneAndUpdate(
        { _id: existing._id, status: existing.status, ...
          (status === 'RETURNED' ? { inventoryRestored: { $ne: true } } : {}) },
        {
          $set: setPayload,
          $push: { statusHistory: historyEntry },
        },
        { new: true, session },
      )
      .lean()
      .exec();

    if (!updated) throw new ConflictException('Trạng thái đơn hàng đã thay đổi');
    if (status === 'RETURNED' && meta?.restockReturnedItems) {
      for (const item of updated.items) await this.restoreStockAtomically(item.productSlug, item.quantity, item.variantSku, session);
    }
    return toOrderDetail(updated as Order & { _id: unknown });
    };
    return status === 'RETURNED' ? this.withTransaction(save) : save();
  }

  async updateCodStatus(id: string, status: Exclude<CodStatus, 'NOT_APPLICABLE' | 'PENDING_COLLECTION'>, note?: string): Promise<OrderDetail> {
    const existing = await this.orderModel.findOne(this.buildFilter(id)).lean().exec();
    if (!existing) throw new ConflictException('Không tìm thấy đơn hàng');
    if (existing.paymentMethod !== 'COD') throw new ConflictException('Đơn không dùng COD');
    const current = existing.codStatus ?? 'PENDING_COLLECTION';
    const allowed = current === 'PENDING_COLLECTION' ? ['COLLECTED_BY_CARRIER', 'FAILED'] :
      current === 'COLLECTED_BY_CARRIER' ? ['REMITTED_TO_SHOP', 'FAILED'] : [];
    if (!allowed.includes(status) || status === 'REMITTED_TO_SHOP' && existing.status !== 'DELIVERED') {
      throw new ConflictException('Chuyển trạng thái COD không hợp lệ');
    }
    const now = new Date();
    const updated = await this.orderModel.findOneAndUpdate(
      { _id: existing._id, codStatus: existing.codStatus ?? { $exists: false } },
      { $set: { codStatus: status, ...(status === 'COLLECTED_BY_CARRIER' ? { codCollectedAt: now } : {}),
        ...(status === 'REMITTED_TO_SHOP' ? { codRemittedAt: now, paymentStatus: 'PAID' } : {}) },
        $push: { statusHistory: { status: existing.status, timestamp: now.toISOString(), actor: 'admin',
          note: note || `COD: ${status}` } } },
      { new: true },
    ).lean().exec();
    if (!updated) throw new ConflictException('Trạng thái COD đã thay đổi');
    return toOrderDetail(updated as Order & { _id: unknown });
  }

  async getAnalytics(year?: number, quarter?: number): Promise<OrderAnalyticsResponse> {
    const local = new Date(Date.now() + 7 * 60 * 60 * 1000);
    const reportYear = year ?? local.getUTCFullYear();
    const reportQuarter = quarter ?? Math.floor(local.getUTCMonth() / 3) + 1;
    const monthStart = (month: number) => new Date(Date.UTC(reportYear, month, 1) - 7 * 60 * 60 * 1000);
    const paidOrders = {
      status: { $ne: 'CANCELLED' },
      $or: [
        { paymentStatus: 'PAID' },
        { paymentStatus: { $exists: false }, status: 'COMPLETED', paymentMethod: { $ne: 'VNPAY_QR' } },
      ],
    };
    const [monthlyRows, topYarnRows, customRatioRows] = await Promise.all([
      // Pipeline 1: Monthly Revenue, Orders & AOV
      this.orderModel
        .aggregate<{
          month: string;
          totalRevenueVnd: number;
          totalOrders: number;
          totalItemsSold: number;
          totalDiscountVnd: number;
          averageOrderValueVnd: number;
        }>([
          { $match: { ...paidOrders, createdAt: { $gte: monthStart(0), $lt: monthStart(12) } } },
          {
            $group: {
              _id: {
                $dateToString: {
                  format: '%Y-%m',
                  date: { $ifNull: ['$createdAt', new Date()] },
                  timezone: 'Asia/Ho_Chi_Minh',
                },
              },
              totalRevenueVnd: { $sum: '$totalVnd' },
              totalItemsSold: { $sum: { $sum: '$items.quantity' } },
              totalDiscountVnd: { $sum: { $ifNull: ['$discountVnd', 0] } },
              totalOrders: { $sum: 1 },
              averageOrderValueVnd: { $avg: '$totalVnd' },
            },
          },
          {
            $project: {
              _id: 0,
              month: '$_id',
              totalRevenueVnd: { $trunc: '$totalRevenueVnd' },
              totalOrders: 1,
              totalItemsSold: 1,
              totalDiscountVnd: 1,
              averageOrderValueVnd: { $round: ['$averageOrderValueVnd', 0] },
            },
          },
          { $sort: { month: 1 } },
        ])
        .exec(),

      // Pipeline 2: Top 5 Yarn SKUs Sold ($unwind -> $group -> $limit 5)
      this.orderModel
        .aggregate<{
          sku: string;
          productName: string;
          totalQuantitySold: number;
          totalSalesValueVnd: number;
        }>([
          { $match: {
            ...paidOrders,
            createdAt: { $gte: monthStart((reportQuarter - 1) * 3), $lt: monthStart(reportQuarter * 3) },
          } },
          { $unwind: '$items' },
          {
            $match: {
              $or: [
                { 'items.productType': 'yarn' },
                { 'items.productCode': { $regex: '^LEN-', $options: 'i' } },
              ],
            },
          },
          {
            $group: {
              _id: { sku: '$items.variantSku', productName: '$items.productName' },
              totalQuantitySold: { $sum: '$items.quantity' },
              totalSalesValueVnd: { $sum: '$items.lineTotalVnd' },
            },
          },
          { $sort: { totalQuantitySold: -1, totalSalesValueVnd: -1 } },
          { $limit: 5 },
          {
            $project: {
              _id: 0,
              sku: '$_id.sku',
              productName: '$_id.productName',
              totalQuantitySold: 1,
              totalSalesValueVnd: { $trunc: '$totalSalesValueVnd' },
            },
          },
        ])
        .exec(),

      // Pipeline 3: Custom Handmade vs Standard Order Ratio ($facet)
      this.orderModel
        .aggregate<{
          orderType: string;
          orderCount: number;
          totalRevenueVnd: number;
          percentageOfOrders: number;
        }>([
          { $match: { status: { $ne: 'CANCELLED' } } },
          {
            $project: {
              totalVnd: 1,
              hasCustomization: {
                $anyElementTrue: {
                  $map: {
                    input: { $ifNull: ['$items', []] },
                    as: 'it',
                    in: {
                      $gt: [
                        {
                          $size: {
                            $objectToArray: { $ifNull: ['$$it.customOptions', {}] },
                          },
                        },
                        0,
                      ],
                    },
                  },
                },
              },
            },
          },
          {
            $group: {
              _id: '$hasCustomization',
              orderCount: { $sum: 1 },
              totalRevenueVnd: { $sum: '$totalVnd' },
            },
          },
          {
            $facet: {
              breakdown: [
                {
                  $project: {
                    orderType: {
                      $cond: [
                        { $eq: ['$_id', true] },
                        'Đơn làm theo yêu cầu (Custom Handmade)',
                        'Đơn tiêu chuẩn (Mua sẵn)',
                      ],
                    },
                    orderCount: 1,
                    totalRevenueVnd: { $trunc: '$totalRevenueVnd' },
                  },
                },
              ],
              total: [
                {
                  $group: {
                    _id: null,
                    grandOrders: { $sum: '$orderCount' },
                  },
                },
              ],
            },
          },
          { $unwind: '$breakdown' },
          {
            $project: {
              _id: 0,
              orderType: '$breakdown.orderType',
              orderCount: '$breakdown.orderCount',
              totalRevenueVnd: '$breakdown.totalRevenueVnd',
              percentageOfOrders: {
                $round: [
                  {
                    $multiply: [
                      {
                        $divide: [
                          '$breakdown.orderCount',
                          { $max: [{ $arrayElemAt: ['$total.grandOrders', 0] }, 1] },
                        ],
                      },
                      100,
                    ],
                  },
                  2,
                ],
              },
            },
          },
        ])
        .exec(),
    ]);

    return {
      monthlyRevenue: monthlyRows,
      topYarns: topYarnRows,
      customOrderRatio: customRatioRows,
    };
  }
}
