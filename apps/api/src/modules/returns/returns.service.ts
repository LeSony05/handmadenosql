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

function toDto(doc: ReturnRequestRecord & { _id: unknown }): ReturnRequest {
  return { id: String(doc._id), orderCode: doc.orderCode, userId: doc.userId, kind: doc.kind,
    status: doc.status, reason: doc.reason as ReturnRequest['reason'], detail: doc.detail,
    items: doc.items, photoUrls: doc.photoUrls, rejectionReason: doc.rejectionReason,
    refundReference: doc.refundReference, refundAmountVnd: doc.refundAmountVnd,
    auditTrail: doc.auditTrail, createdAt: new Date(doc.createdAt ?? new Date()).toISOString() };
}

@Injectable()
export class ReturnsService {
  constructor(
    @InjectModel(ReturnRequestRecord.name) private readonly requests: Model<ReturnRequestDocument>,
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
    const order = await this.orders.getOrder(input.orderCode);
    if (order.userId !== userId) throw new NotFoundException('Không tìm thấy đơn hàng');
    const items = input.items ?? order.items.map(({ productSlug, quantity }) => ({ productSlug, quantity }));
    if (new Set(items.map((item) => item.productSlug)).size !== items.length || items.some((item) =>
      !order.items.some((line) => line.productSlug === item.productSlug && item.quantity <= line.quantity))) {
      throw new BadRequestException('Sản phẩm hoặc số lượng đổi trả không hợp lệ');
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
      if (items.some((item) => order.items.some((line) => line.productSlug === item.productSlug &&
        line.customOptions && Object.values(line.customOptions).some(Boolean))) &&
        !['SHOP_ERROR', 'DAMAGED_IN_TRANSIT'].includes(input.reason)) {
        throw new ConflictException('Hàng cá nhân hóa chỉ nhận đổi trả khi lỗi từ shop hoặc vận chuyển');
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
            await this.repository.cancelPaidForRefund(order.id, session);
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

  async review(id: string, raw: unknown, adminId: string): Promise<ReturnRequest> {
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
    if (input.status === 'REFUNDED' && (!input.refundReference || !input.refundAmountVnd || input.refundAmountVnd > order.totalVnd)) {
      throw new BadRequestException('Cần mã tham chiếu hoàn tiền và số tiền hợp lệ');
    }
    const now = new Date().toISOString();
    const apply = async (session?: import('mongoose').ClientSession) => {
    const updated = await this.requests.findOneAndUpdate({ _id: id, status: current.status },
      { $set: { status: input.status, ...(input.rejectionReason ? { rejectionReason: input.rejectionReason } : {}),
        ...(input.refundReference ? { refundReference: input.refundReference,
          refundAmountVnd: input.refundAmountVnd } : {}) },
        ...(input.status === 'REJECTED' || input.status === 'REFUNDED' ? { $unset: { activeKey: true } } : {}),
        $push: { auditTrail: { at: now, actorId: adminId, actorRole: 'admin', from: current.status,
          to: input.status, note: input.rejectionReason ?? input.refundReference ?? (input.restock ? 'Đã nhập lại kho' : '') } } },
      { new: true, session }).lean().exec();
    if (!updated) throw new ConflictException('Yêu cầu đã được cập nhật');
    if (input.status === 'ITEM_RECEIVED' && input.restock) {
      if (!this.repository.restockReturnedOnce) throw new ConflictException('Chưa hỗ trợ nhập lại kho');
      await this.repository.restockReturnedOnce(order.id, current.items, session);
    }
    return updated;
    };
    const updated = input.status === 'ITEM_RECEIVED' && input.restock && this.repository.withTransaction
      ? await this.repository.withTransaction(apply) : await apply();
    await this.notify(order, `Yêu cầu sau bán: ${input.status}`);
    return toDto(updated as ReturnRequestRecord & { _id: unknown });
  }
}
