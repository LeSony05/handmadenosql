import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { CreateReturnRequestSchema, ReviewReturnRequestSchema, type OrderDetail, type ReturnRequest } from '@handmade/shared-types';
import { OrdersService } from '../orders/orders.service.js';
import { ORDERS_REPOSITORY, type OrdersRepositoryPort } from '../orders/orders.repository.js';
import { EmailService } from '../notifications/email.service.js';
import { renderEmail } from '../notifications/email-templates.js';
import { loadEnvironment } from '../../config/environment.js';
import { ReturnRequestRecord, type ReturnRequestDocument } from './return-request.schema.js';
import { RefundTransaction, type RefundTransactionDocument } from './refund-transaction.schema.js';
import { Order, type OrderDocument } from '../orders/order.schema.js';

function toDto(doc: ReturnRequestRecord & { _id: unknown }): ReturnRequest {
  return { id: String(doc._id), orderCode: doc.orderCode, userId: doc.userId, kind: doc.kind,
    status: doc.status, reason: doc.reason as ReturnRequest['reason'], detail: doc.detail,
    items: doc.items, photoUrls: doc.photoUrls, rejectionReason: doc.rejectionReason,
    refundReference: doc.refundReference, refundAmountVnd: doc.refundAmountVnd,
    refundEvidenceUrl: doc.refundEvidenceUrl,
    auditTrail: doc.auditTrail, createdAt: new Date(doc.createdAt ?? new Date()).toISOString() };
}

@Injectable()
export class ReturnsService {
  constructor(
    @InjectModel(ReturnRequestRecord.name) private readonly requests: Model<ReturnRequestDocument>,
    @InjectModel(RefundTransaction.name) private readonly refunds: Model<RefundTransactionDocument>,
    @InjectModel(Order.name) private readonly orderRecords: Model<OrderDocument>,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(ORDERS_REPOSITORY) private readonly repository: OrdersRepositoryPort,
    @Inject(EmailService) private readonly email: EmailService,
  ) {}

  private async notify(order: OrderDetail, status: string) {
    if (!order.customerEmail) return;
    const trackingUrl = new URL('/orders/track', loadEnvironment().webPublicUrl);
    trackingUrl.searchParams.set('code', order.orderCode);
    await this.email.enqueue('shipping-update', { to: order.customerEmail,
      ...renderEmail('shipping-update', { order, status, trackingUrl: trackingUrl.toString() }) }).catch(() => undefined);
  }

  async create(raw: unknown, userId: string): Promise<ReturnRequest> {
    const parsed = CreateReturnRequestSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException({ message: 'Yêu cầu sau bán không hợp lệ', fieldErrors: parsed.error.flatten().fieldErrors });
    const input = parsed.data;
    const localReturnPrefix = `${loadEnvironment().storagePublicUrl.replace(/\/$/, '')}/return/`;
    if (input.photoUrls.some((url) => !url.startsWith('https://') &&
      !(process.env.NODE_ENV !== 'production' && url.startsWith(localReturnPrefix)))) {
      throw new BadRequestException('Ảnh chứng cứ phải dùng HTTPS hoặc kho ảnh thử nghiệm của cửa hàng');
    }
    const order = await this.orders.getOrder(input.orderCode);
    if (order.userId !== userId) throw new NotFoundException('Không tìm thấy đơn hàng');
    const requested = input.items ?? order.items.map(({ productSlug, variantSku, quantity }, orderLineIndex) =>
      ({ productSlug, variantSku, orderLineIndex, quantity }));
    const items = requested.map((item) => {
      const matches = order.items.map((line, index) => ({ line, index })).filter(({ line, index }) =>
        (item.orderLineIndex === undefined || index === item.orderLineIndex) &&
        line.productSlug === item.productSlug && (!item.variantSku || line.variantSku === item.variantSku));
      if (matches.length !== 1) {
        throw new BadRequestException('Cần xác định đúng dòng hàng đã mua và SKU biến thể');
      }
      const match = matches[0]!;
      if (item.quantity > match.line.quantity) {
        throw new BadRequestException('Sản phẩm hoặc số lượng đổi trả không hợp lệ');
      }
      return { productSlug: item.productSlug, variantSku: match.line.variantSku,
        orderLineIndex: match.index, quantity: item.quantity };
    });
    if (new Set(items.map((item) => item.orderLineIndex)).size !== items.length) {
      throw new BadRequestException('Không thể lặp lại cùng dòng hàng trong một yêu cầu');
    }
    const isCancel = input.kind === 'CANCEL_REQUEST';
    if (isCancel) {
      if (!['PENDING', 'CONFIRMED'].includes(order.status)) throw new ConflictException('Đơn đã qua giai đoạn được hủy trực tiếp');
      if (order.paymentMethod === 'VNPAY_QR' && order.paymentStatus !== 'PAID') throw new ConflictException('Cần đối soát VNPAY trước khi hủy');
    } else {
      if (!['DELIVERED', 'COMPLETED'].includes(order.status)) throw new ConflictException('Đơn chưa giao thành công');
      const deliveredAt = order.shipping?.deliveredAt ?? order.statusHistory?.find((entry) => entry.status === 'DELIVERED')?.timestamp;
      if (!deliveredAt || Date.now() - new Date(deliveredAt).getTime() > 7 * 24 * 3600_000) {
        throw new ConflictException('Đã quá 7 ngày kể từ khi nhận hàng');
      }
      if (items.some((item) => { const line = order.items[item.orderLineIndex];
        return line?.customOptions && Object.values(line.customOptions).some(Boolean); }) &&
        !['SHOP_ERROR', 'DAMAGED_IN_TRANSIT'].includes(input.reason)) {
        throw new ConflictException('Hàng cá nhân hóa chỉ nhận đổi trả khi lỗi từ shop hoặc vận chuyển');
      }
    }
    if (!isCancel) {
      const previous = await this.requests.find({ orderCode: order.orderCode, kind: { $ne: 'CANCEL_REQUEST' },
        status: { $nin: ['REJECTED', 'CANCELLED'] } }).lean().exec();
      for (const item of items) {
        const purchased = order.items[item.orderLineIndex]?.quantity ?? 0;
        const alreadyRequested = previous.reduce((sum, request) => sum + request.items
          .filter((line) => line.orderLineIndex === item.orderLineIndex ||
            line.orderLineIndex === undefined && line.productSlug === item.productSlug &&
            (!line.variantSku || line.variantSku === item.variantSku))
          .reduce((part, line) => part + line.quantity, 0), 0);
        if (item.quantity + alreadyRequested > purchased) throw new ConflictException('Số lượng đổi trả vượt số đã mua');
      }
    }
    const activeKey = `${order.orderCode}:${userId}`;
    if (await this.requests.exists({ activeKey })) throw new ConflictException('Đơn đã có yêu cầu sau bán đang mở');
    const status = isCancel ? (order.paymentMethod === 'VNPAY_QR' ? 'PENDING_REFUND' : 'APPROVED') : 'PENDING';
    let created: ReturnRequestDocument;
    try {
      const createAndCancel = async (session?: import('mongoose').ClientSession) => {
        const [request] = await this.requests.create([{ orderCode: order.orderCode, userId, kind: input.kind, status,
          reason: input.reason, detail: input.detail, items, photoUrls: input.photoUrls, activeKey,
          auditTrail: [{ at: new Date().toISOString(), actorId: userId, actorRole: 'customer', to: status, note: input.detail }] }], { session });
        if (!request) throw new Error('Không thể tạo yêu cầu sau bán');
        if (isCancel) {
          if (order.paymentMethod === 'VNPAY_QR') {
            if (!this.repository.cancelPaidForRefund) throw new ConflictException('Chưa hỗ trợ hoàn tiền VNPAY');
            await this.repository.cancelPaidForRefund(order.id, userId, session);
          } else if (!await this.repository.markCancelledAndRestoreOnce(order.id, { actorRole: 'customer', actor: userId }, session)) {
            throw new NotFoundException('Không tìm thấy đơn hàng');
          }
        }
        return request;
      };
      created = isCancel && this.repository.withTransaction
        ? await this.repository.withTransaction(createAndCancel) : await createAndCancel();
    } catch (error) {
      if ((error as { code?: number }).code === 11000) throw new ConflictException('Đơn đã có yêu cầu sau bán đang mở');
      throw error;
    }
    await this.notify(order, isCancel ? 'Yêu cầu hủy đã được tiếp nhận' : 'Yêu cầu đổi trả/hoàn tiền đã được tiếp nhận');
    return toDto(created.toObject() as ReturnRequestRecord & { _id: unknown });
  }

  async list(userId?: string) {
    const docs = await this.requests.find(userId ? { userId } : {}).sort({ createdAt: -1 }).lean().exec();
    return { items: docs.map((doc) => toDto(doc as ReturnRequestRecord & { _id: unknown })) };
  }

  async cancelRequest(id: string, userId: string): Promise<ReturnRequest> {
    const now = new Date().toISOString();
    const updated = await this.requests.findOneAndUpdate({ _id: id, userId, status: 'PENDING',
      kind: { $ne: 'CANCEL_REQUEST' } }, { $set: { status: 'CANCELLED' }, $unset: { activeKey: true },
      $push: { auditTrail: { at: now, actorId: userId, actorRole: 'customer', from: 'PENDING',
        to: 'CANCELLED', note: 'Khách rút yêu cầu trước khi shop xử lý' } } }, { new: true }).lean().exec();
    if (!updated) throw new ConflictException('Yêu cầu không thể rút hoặc không thuộc tài khoản');
    return toDto(updated as ReturnRequestRecord & { _id: unknown });
  }

  async review(id: string, raw: unknown, adminId: string, actorRole: 'admin' | 'owner' | 'order_staff' = 'admin'): Promise<ReturnRequest> {
    const parsed = ReviewReturnRequestSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Quyết định sau bán không hợp lệ');
    const input = parsed.data;
    const current = await this.requests.findById(id).lean().exec();
    if (!current) throw new NotFoundException('Không tìm thấy yêu cầu');
    const transitions: Record<string, string[]> = {
      PENDING: ['APPROVED', 'REJECTED'], PENDING_REFUND: ['REFUNDED'],
      APPROVED: current.kind === 'RETURN_EXCHANGE' ? ['ITEM_RECEIVED', 'REJECTED'] : ['ITEM_RECEIVED', 'REFUNDED', 'REJECTED'],
      ITEM_RECEIVED: ['REFUNDED'],
    };
    if (!transitions[current.status]?.includes(input.status)) throw new ConflictException('Trạng thái yêu cầu không thể chuyển');
    if (input.status === 'REJECTED' && !input.rejectionReason) throw new BadRequestException('Cần lý do từ chối');
    if (input.status === 'ITEM_RECEIVED' && input.restock === undefined) throw new BadRequestException('Cần xác nhận có nhập lại kho hay không');
    const order = await this.orders.getOrder(current.orderCode);
    if (input.status === 'REFUNDED' && (!input.refundReference || !input.refundAmountVnd || !input.refundEvidenceUrl)) {
      throw new BadRequestException('Cần mã tham chiếu, số tiền và bằng chứng hoàn tiền');
    }
    if (input.status === 'REFUNDED' && current.kind !== 'CANCEL_REQUEST') {
      const maxForLines = current.items.reduce((sum, item) => {
        const lines = order.items.filter((line, index) =>
          (item.orderLineIndex === undefined || index === item.orderLineIndex) &&
          line.productSlug === item.productSlug && (!item.variantSku || line.variantSku === item.variantSku));
        if (lines.length !== 1) throw new ConflictException('Yêu cầu cũ thiếu vị trí dòng hàng và không thể xác định giá trị');
        const quantity = lines.reduce((count, line) => count + line.quantity, 0);
        const net = lines.reduce((amount, line) => amount + (line.netLineTotalVnd ?? line.lineTotalVnd), 0);
        return sum + (quantity ? Math.floor(net * item.quantity / quantity) : 0);
      }, 0);
      if (input.refundAmountVnd! > maxForLines) throw new ConflictException('Số tiền hoàn vượt giá trị hàng sau giảm giá');
    }
    const now = new Date().toISOString();
    const apply = async (session?: import('mongoose').ClientSession) => {
    let refundedAfter = order.refundedVnd ?? 0;
    if (input.status === 'REFUNDED' && !session) throw new ConflictException('Hoàn tiền yêu cầu MongoDB replica set để ghi sổ an toàn');
    if (input.status === 'REFUNDED') {
      const paidVnd = order.paymentMethod === 'VNPAY_QR'
        ? (order.paymentStatus === 'PAID' ? order.totalVnd : 0)
        : (order.codCollectedAt ? order.codCollectedVnd ?? 0 : 0);
      const reserved = await this.orderRecords.findOneAndUpdate({ _id: order.id,
        $expr: { $gte: [{ $subtract: [paidVnd, { $ifNull: ['$refundedVnd', 0] }] }, input.refundAmountVnd!] } },
        { $inc: { refundedVnd: input.refundAmountVnd! } }, { session, new: true }).lean().exec();
      if (!reserved) throw new ConflictException('Số tiền hoàn vượt số tiền đã thu còn lại');
      refundedAfter = reserved.refundedVnd ?? 0;
    }
    const updated = await this.requests.findOneAndUpdate({ _id: id, status: current.status },
      { $set: { status: input.status, ...(input.rejectionReason ? { rejectionReason: input.rejectionReason } : {}),
        ...(input.refundReference ? { refundReference: input.refundReference,
          refundAmountVnd: input.refundAmountVnd, refundEvidenceUrl: input.refundEvidenceUrl } : {}) },
        ...(input.status === 'REJECTED' || input.status === 'REFUNDED' ? { $unset: { activeKey: true } } : {}),
        $push: { auditTrail: { at: now, actorId: adminId, actorRole, from: current.status,
          to: input.status, note: input.rejectionReason ?? input.refundReference ?? (input.restock ? 'Đã nhập lại kho' : '') } } },
      { new: true, session }).lean().exec();
    if (!updated) throw new ConflictException('Yêu cầu đã được cập nhật');
    if (input.status === 'REFUNDED') {
      await this.refunds.create([{ returnRequestId: id, orderCode: order.orderCode,
        amountVnd: input.refundAmountVnd!, status: 'SUCCEEDED', reference: input.refundReference!,
        evidenceUrl: input.refundEvidenceUrl!, actorId: adminId }], { session });
      await this.requests.db.collection('business_audit').insertOne({ action: 'REFUND_CONFIRMED', actorId: adminId,
        targetType: 'return_request', targetId: id, reference: input.refundReference,
        before: { status: current.status, refundedVnd: order.refundedVnd ?? 0 },
        after: { status: 'REFUNDED', refundAmountVnd: input.refundAmountVnd,
          refundedVnd: refundedAfter },
        reason: input.refundReference, at: new Date(now),
      }, { session });
    }
    if (input.status === 'ITEM_RECEIVED' && input.restock) {
      if (!this.repository.restockReturnedOnce) throw new ConflictException('Chưa hỗ trợ nhập lại kho');
      await this.repository.restockReturnedOnce(order.id, id, current.items, session);
    }
    return updated;
    };
    const updated = (input.status === 'REFUNDED' || input.status === 'ITEM_RECEIVED' && input.restock) && this.repository.withTransaction
      ? await this.repository.withTransaction(apply) : await apply();
    await this.notify(order, `Yêu cầu sau bán: ${input.status}`);
    return toDto(updated as ReturnRequestRecord & { _id: unknown });
  }
}
