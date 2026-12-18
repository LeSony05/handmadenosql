import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import { GhnWebhookSchema, type GhnWebhook, type OrderStatus } from '@handmade/shared-types';
import { Order, type OrderDocument } from '../orders/order.schema.js';
import { EmailService } from '../notifications/email.service.js';

function mappedStatus(status: string): OrderStatus | undefined {
  if (status === 'delivery_fail') return 'DELIVERY_FAILED';
  if (status === 'delivered') return 'DELIVERED';
  if (status === 'return' || status === 'returned') return 'RETURNED';
  return undefined;
}
@Injectable()
export class ShippingWebhookService {
  constructor(@InjectModel(Order.name) private readonly orders: Model<OrderDocument>,
    @Inject(EmailService) private readonly email: EmailService) {}

  async apply(raw: unknown): Promise<{ applied: boolean; status?: string }> {
    const parsed = GhnWebhookSchema.safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Webhook GHN không hợp lệ');
    const event: GhnWebhook = parsed.data;
    const key = createHash('sha256').update(`${event.OrderCode}:${event.Type}:${event.Time}`).digest('hex');
    const order = await this.orders.findOne({ orderCode: event.ClientOrderCode, trackingNumber: event.OrderCode,
      'shipping.carrierCode': 'GHN' }).lean().exec();
    if (!order) throw new NotFoundException('Không tìm thấy vận đơn GHN');
    if (order.shippingEventKeys?.includes(key)) return { applied: false, status: order.status };
    const next = mappedStatus(event.Status);
    const from = order.status;
    const transition = next && next !== from && (
      (next === 'DELIVERY_FAILED' && from === 'SHIPPING') ||
      (next === 'DELIVERED' && (from === 'SHIPPING' || from === 'DELIVERY_FAILED')) ||
      (next === 'RETURNED' && (from === 'SHIPPING' || from === 'DELIVERY_FAILED')));
    const shipping = { ...order.shipping,
      trackingEvents: [...(order.shipping?.trackingEvents ?? []), { status: event.Status, time: event.Time,
        description: event.Description ?? event.Reason ?? '' }],
      ...(transition && next === 'DELIVERY_FAILED' ? { lastDeliveryFailureReason: event.Reason || 'GHN thông báo giao hàng thất bại' } : {}),
      ...(transition && next === 'DELIVERED' ? { deliveredAt: event.Time } : {}),
      ...(transition && next === 'RETURNED' ? { returnedAt: event.Time } : {}),
    };
    const set: Record<string, unknown> = { shipping };
    const push: Record<string, unknown> = { shippingEventKeys: key };
    if (transition) {
      set.status = next;
      push.statusHistory = { status: next, timestamp: event.Time, actor: 'GHN', note: event.Reason || event.Description || event.Status };
      if (next === 'DELIVERED' && order.paymentMethod === 'COD' && order.codStatus === 'PENDING_COLLECTION' &&
        event.CODAmount === (order.codAmountVnd ?? order.totalVnd)) {
        set.codStatus = 'COLLECTED_BY_CARRIER'; set.codCollectedAt = new Date(event.Time);
        set.codCollectedVnd = event.CODAmount;
      }
      if (next === 'RETURNED' && order.paymentMethod === 'COD' && order.codStatus !== 'REMITTED_TO_SHOP') set.codStatus = 'FAILED';
    }
    const updated = await this.orders.findOneAndUpdate({ _id: order._id, status: from, shippingEventKeys: { $ne: key } },
      { $set: set, $push: push }, { new: true }).lean().exec();
    if (!updated) {
      const current = await this.orders.findById(order._id).lean().exec();
      if (current?.shippingEventKeys?.includes(key)) return { applied: false, status: current.status };
      throw new ConflictException('Đơn đang được cập nhật; GHN cần gửi lại webhook');
    }
    if (transition && (next === 'DELIVERY_FAILED' || next === 'RETURNED') && updated.customerEmail) {
      const content = next === 'DELIVERY_FAILED' ? 'Giao hàng thất bại' : 'Đơn hàng đang được hoàn về cửa hàng';
      await this.email.enqueue('shipping-update', { to: updated.customerEmail,
        subject: `Mây & Len: ${content} (${updated.orderCode})`,
        text: `${content}. Mã đơn ${updated.orderCode}. ${event.Reason ?? ''}`,
        html: `<p>${content}. Mã đơn ${updated.orderCode}.</p>` });
    }
    return { applied: true, status: updated.status };
  }
}
