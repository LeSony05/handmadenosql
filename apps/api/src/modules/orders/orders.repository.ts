import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, type FilterQuery, type Model } from 'mongoose';
import type {
  CraftingAssignment,
  CraftingProgress,
  OrderAnalyticsResponse,
  OrderDetail,
  OrderStatus,
  OrderStatusHistoryEntry,
  ProductType,
  ProductVariant,
  VisualTheme,
} from '@handmade/shared-types';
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
  note?: string;
  craftingAssignedTo?: CraftingAssignment;
  trackingNumber?: string;
}

export interface OrdersRepositoryPort {
  getAuthoritativeProduct(slug: string): Promise<AuthoritativeProductSnapshot | null>;
  reserveStockAtomically(slug: string, quantity: number, variantSku?: string): Promise<boolean>;
  restoreStockAtomically(slug: string, quantity: number, variantSku?: string): Promise<void>;
  createOrder(order: Omit<OrderDetail, 'id'>): Promise<OrderDetail>;
  findByCodeOrId(codeOrId: string): Promise<OrderDetail | null>;
  findAll(userId?: string): Promise<OrderDetail[]>;
  markCancelledAndRestoreOnce(codeOrId: string, meta?: UpdateOrderStatusMeta): Promise<OrderDetail | null>;
  updateStatus(
    codeOrId: string,
    status: OrderStatus,
    meta?: UpdateOrderStatusMeta,
  ): Promise<OrderDetail | null>;
  getAnalytics?(year?: number, quarter?: number): Promise<OrderAnalyticsResponse>;
  recordVnpayPayment?(id: string, transactionNo: string, successful: boolean): Promise<boolean>;
  findByArtisan?(id: string): Promise<OrderDetail[]>;
  updateCraftingProgress?(id: string, progress: CraftingProgress, actor: string): Promise<OrderDetail>;
  claimVoucher?(userId: string, voucherCode: string, orderCode: string): Promise<boolean>;
  releaseVoucher?(voucherCode: string, orderCode: string): Promise<void>;
}

function toOrderDetail(doc: Order & { _id: unknown }): OrderDetail {
  return {
    id: String(doc._id),
    orderCode: doc.orderCode,
    userId: doc.userId,
    customerEmail: doc.customerEmail,
    status: doc.status,
    paymentMethod: doc.paymentMethod === 'VNPAY_QR' ? 'VNPAY_QR' : 'COD',
    paymentStatus: doc.paymentStatus ?? (doc.status === 'COMPLETED' && doc.paymentMethod !== 'VNPAY_QR'
      ? 'PAID' : undefined),
    shippingAddress: doc.shippingAddress,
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
  constructor(
    @InjectModel(Order.name)
    private readonly orderModel: Model<OrderDocument>,
    @InjectModel(Product.name)
    private readonly productModel: Model<ProductDocument>,
    @Inject(REDIS_KV_STORE)
    private readonly cache: RedisKeyValueStorePort,
    @InjectModel(Review.name)
    private readonly reviewModel: Model<ReviewDocument>,
  ) {}

  private async invalidateProduct(slug: string) {
    await this.cache.del(`cache:product:${slug}`).catch(() => undefined);
  }

  async getAuthoritativeProduct(slug: string): Promise<AuthoritativeProductSnapshot | null> {
    const doc = await this.productModel.findOne({ slug, status: { $nin: ['draft', 'archived'] } }).lean().exec();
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
          { new: true },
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
        { new: true },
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
  ): Promise<void> {
    if (variantSku) {
      const restoredVariant = await this.productModel
        .findOneAndUpdate(
          { slug, 'variants.sku': variantSku },
          { $inc: { stock: quantity, 'variants.$.stock': quantity } },
        )
        .lean()
        .exec();
      if (restoredVariant) {
        await this.invalidateProduct(slug);
        return;
      }
    }

    await this.productModel
      .findOneAndUpdate({ slug }, { $inc: { stock: quantity } })
      .lean()
      .exec();
    await this.invalidateProduct(slug);
  }

  async createOrder(order: Omit<OrderDetail, 'id'>): Promise<OrderDetail> {
    const created = await this.orderModel.create(order);
    return toOrderDetail(created.toObject() as Order & { _id: unknown });
  }

  async claimVoucher(userId: string, voucherCode: string, orderCode: string): Promise<boolean> {
    const result = await this.reviewModel.updateOne(
      { _id: voucherCode.slice(4), userId, voucherOrderCode: { $exists: false } },
      { $set: { voucherOrderCode: orderCode } },
    ).exec();
    return result.modifiedCount === 1;
  }

  async releaseVoucher(voucherCode: string, orderCode: string): Promise<void> {
    await this.reviewModel.updateOne(
      { _id: voucherCode.slice(4), voucherOrderCode: orderCode },
      { $unset: { voucherOrderCode: true } },
    ).exec();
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

  async recordVnpayPayment(id: string, transactionNo: string, successful: boolean): Promise<boolean> {
    const result = await this.orderModel.updateOne(
      { _id: id, paymentMethod: 'VNPAY_QR', paymentStatus: 'PENDING', status: 'PENDING' },
      {
        $set: {
          paymentStatus: successful ? 'PAID' : 'FAILED',
          ...(successful ? { status: 'CONFIRMED', paymentTransactionNo: transactionNo } : {}),
        },
        $push: { statusHistory: {
          status: successful ? 'CONFIRMED' : 'PENDING',
          timestamp: new Date().toISOString(),
          actor: 'vnpay',
          note: successful ? 'VNPAY xác nhận thanh toán' : 'VNPAY báo giao dịch không thành công',
        } },
      },
    ).exec();
    return result.modifiedCount === 1;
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
  ): Promise<OrderDetail | null> {
    const existing = await this.orderModel.findOne(this.buildFilter(codeOrId)).lean().exec();
    if (!existing) return null;

    if (existing.status !== 'PENDING') {
      throw new ConflictException(
        `Không thể hủy đơn hàng ở trạng thái "${existing.status}" (chỉ hủy được đơn PENDING)`,
      );
    }
    if (existing.paymentMethod === 'VNPAY_QR' && existing.paymentStatus === 'PENDING') {
      throw new ConflictException('Cần chờ kết quả đối soát VNPAY trước khi hủy đơn');
    }

    const historyEntry: OrderStatusHistoryEntry = {
      status: 'CANCELLED',
      timestamp: new Date().toISOString(),
      actor: meta?.actor ?? 'customer',
      note: meta?.note ?? 'Hủy đơn và hoàn tồn kho tự động',
    };

    const updated = await this.orderModel
      .findOneAndUpdate(
        {
          _id: existing._id,
          status: 'PENDING',
          inventoryRestored: { $ne: true },
          $nor: [{ paymentMethod: 'VNPAY_QR', paymentStatus: 'PENDING' }],
        },
        {
          $set: {
            status: 'CANCELLED',
            inventoryRestored: true,
          },
          $push: {
            statusHistory: historyEntry,
          },
        },
        { new: true },
      )
      .lean()
      .exec();

    if (!updated) {
      throw new ConflictException('Đơn hàng đã được hủy hoặc hoàn tồn kho trước đó');
    }

    for (const item of updated.items) {
      await this.restoreStockAtomically(item.productSlug, item.quantity, item.variantSku);
    }
    if (updated.voucherCode) await this.releaseVoucher(updated.voucherCode, updated.orderCode);

    return toOrderDetail(updated as Order & { _id: unknown });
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
    const allowed: Partial<Record<OrderStatus, OrderStatus[]>> = {
      PENDING: existing.paymentMethod === 'VNPAY_QR' ? [] : ['CONFIRMED'],
      CONFIRMED: requiresCrafting ? ['CRAFTING'] : ['PACKAGING'],
      CRAFTING: ['PACKAGING'],
      PACKAGING: ['SHIPPING'],
      SHIPPING: ['COMPLETED'],
    };
    if (!allowed[existing.status]?.includes(status)) {
      throw new ConflictException(`Không thể chuyển đơn từ ${existing.status} sang ${status}`);
    }
    if (status === 'CRAFTING' && !meta?.craftingAssignedTo) {
      throw new ConflictException('Cần gán thợ trước khi chuyển đơn sang chế tác');
    }
    if (status === 'SHIPPING' && !meta?.trackingNumber) {
      throw new ConflictException('Cần mã vận đơn khi bàn giao cho đơn vị vận chuyển');
    }
    const historyEntry: OrderStatusHistoryEntry = {
      status,
      timestamp: new Date().toISOString(),
      actor: meta?.actor ?? 'admin',
      note: meta?.note,
    };

    const setPayload: Record<string, unknown> = { status };
    if (status === 'SHIPPING') setPayload.trackingNumber = meta?.trackingNumber;
    if (status === 'COMPLETED' && existing.paymentMethod !== 'VNPAY_QR') {
      setPayload.paymentStatus = 'PAID';
    }
    if (meta?.craftingAssignedTo) {
      setPayload.craftingAssignedTo = meta.craftingAssignedTo;
    }

    const updated = await this.orderModel
      .findOneAndUpdate(
        { _id: existing._id, status: existing.status },
        {
          $set: setPayload,
          $push: { statusHistory: historyEntry },
        },
        { new: true },
      )
      .lean()
      .exec();

    if (!updated) throw new ConflictException('Trạng thái đơn hàng đã thay đổi');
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
