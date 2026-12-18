import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { DeliveryActionInput, DeliveryAssignment, OrderDetail, ShippingSelection } from '@handmade/shared-types';
import { Order, type OrderDocument } from './order.schema.js';
import { toOrderDetail } from './orders.repository.js';
import { OrdersService } from './orders.service.js';

@Injectable()
export class DeliveryService {
  constructor(
    @InjectModel(Order.name) private readonly orders: Model<OrderDocument>,
    @Inject(OrdersService) private readonly orderService: OrdersService,
  ) {}

  async assignedTo(driverId: string): Promise<OrderDetail[]> {
    const rows = await this.orders.find({ 'deliveryAssignedTo.driverId': driverId,
      status: { $in: ['PACKAGING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED'] } })
      .sort({ createdAt: -1 }).limit(100).lean().exec();
    return rows.map((row) => toOrderDetail(row as Order & { _id: unknown }));
  }

  async dispatchBoard(): Promise<OrderDetail[]> {
    const rows = await this.orders.find({ $or: [
      { status: 'PACKAGING', 'shipping.carrierCode': { $ne: 'GHN' } },
      { 'deliveryAssignedTo.driverId': { $exists: true },
        status: { $in: ['SHIPPING', 'DELIVERY_FAILED', 'DELIVERED'] } },
    ] }).sort({ createdAt: -1 }).limit(200).lean().exec();
    return rows.map((row) => toOrderDetail(row as Order & { _id: unknown }));
  }

  async assign(orderCode: string, driverId: string, driverName: string, adminId: string): Promise<OrderDetail> {
    const now = new Date().toISOString();
    const assignment: DeliveryAssignment = { driverId, driverName, assignedAt: now };
    const updated = await this.orders.findOneAndUpdate({ orderCode, status: 'PACKAGING',
      'shipping.carrierCode': { $ne: 'GHN' }, 'deliveryAssignedTo.pickedUpAt': { $exists: false },
      'deliveryAssignedTo.driverId': { $ne: driverId },
      trackingNumber: { $exists: false } }, {
      $set: { deliveryAssignedTo: assignment },
      $push: { statusHistory: { status: 'PACKAGING', timestamp: now,
        actor: `admin:${adminId}`, note: `Phân công giao nội bộ cho ${driverName}` } },
    }, { new: true }).lean().exec();
    if (updated) return toOrderDetail(updated as Order & { _id: unknown });
    const existing = await this.orders.findOne({ orderCode }).lean().exec();
    if (!existing) throw new NotFoundException('Không tìm thấy đơn hàng');
    if (existing.status === 'PACKAGING' && existing.deliveryAssignedTo?.driverId === driverId) {
      return toOrderDetail(existing as Order & { _id: unknown });
    }
    throw new ConflictException('Đơn đã được nhận kiện hoặc không còn ở bước đóng gói');
  }

  async act(orderCode: string, driverId: string, input: DeliveryActionInput): Promise<OrderDetail> {
    const existing = await this.orders.findOne({ orderCode, 'deliveryAssignedTo.driverId': driverId }).lean().exec();
    if (!existing) throw new NotFoundException('Không tìm thấy đơn được phân công');
    const { action } = input;
    const currentStatus = action === 'PICK_UP' ? 'PACKAGING' : 'SHIPPING';
    if (existing.status !== currentStatus || existing.shipping?.carrierCode === 'GHN') {
      throw new ConflictException('Đơn không còn ở trạng thái cho phép cập nhật');
    }
    if (action === 'DELIVERED') {
      const due = existing.codAmountVnd ?? existing.totalVnd;
      if (existing.paymentMethod === 'COD' && input.codCollectedVnd !== due) {
        throw new ConflictException(`Cần xác nhận đã thu đúng ${due}đ COD`);
      }
      if (existing.paymentMethod !== 'COD' && input.codCollectedVnd) {
        throw new ConflictException('Đơn thanh toán trước không thu COD');
      }
    }
    const now = new Date().toISOString();
    const nextStatus = action === 'PICK_UP' ? 'SHIPPING' : action;
    const shipping: ShippingSelection = {
      ...existing.shipping,
      carrierCode: existing.shipping?.carrierCode ?? 'STANDARD', carrierName: 'Mây & Len',
      serviceName: existing.shipping?.serviceName ?? 'Nhân viên shop giao',
      trackingNumber: existing.shipping?.trackingNumber ?? `ML-LOCAL-${orderCode}`,
      estimatedDeliveryDate: existing.shipping?.estimatedDeliveryDate ?? now.slice(0, 10),
      deliveryAttempts: existing.shipping?.deliveryAttempts ?? 0,
      trackingEvents: [...(existing.shipping?.trackingEvents ?? []), {
        status: nextStatus, time: now,
        description: action === 'DELIVERY_FAILED' ? input.reason : action === 'PICK_UP' ? 'Nhân viên đã nhận kiện hàng' :
          `Đã giao cho ${input.receivedBy}`,
      }],
    };
    if (action === 'PICK_UP') shipping.deliveryAttempts += 1;
    if (action === 'DELIVERY_FAILED') shipping.lastDeliveryFailureReason = input.reason;
    if (action === 'DELIVERED') shipping.deliveredAt = now;
    const set: Record<string, unknown> = { status: nextStatus, shipping };
    if (action === 'PICK_UP') {
      set.trackingNumber = shipping.trackingNumber;
      set.deliveryAssignedTo = { ...existing.deliveryAssignedTo, pickedUpAt: now };
    }
    if (action === 'DELIVERED' && existing.paymentMethod === 'COD' && existing.codStatus === 'PENDING_COLLECTION') {
      set.codStatus = 'COLLECTED_BY_CARRIER';
      set.codCollectedAt = new Date(now);
      set.codCollectedVnd = input.codCollectedVnd;
    }
    const updated = await this.orders.findOneAndUpdate({ orderCode, status: currentStatus,
      'deliveryAssignedTo.driverId': driverId, 'shipping.carrierCode': { $ne: 'GHN' } }, {
      $set: set,
      $push: { statusHistory: { status: nextStatus, timestamp: now,
        actor: `delivery:${driverId}`, note: action === 'DELIVERY_FAILED' ? input.reason :
          action === 'PICK_UP' ? 'Đã nhận kiện hàng' : `Giao cho ${input.receivedBy}; COD ${input.codCollectedVnd ?? 0}đ` } },
    }, { new: true }).lean().exec();
    if (!updated) throw new ConflictException('Đơn vừa được cập nhật bởi người khác');
    const detail = toOrderDetail(updated as Order & { _id: unknown });
    await this.orderService.notifyDeliveryUpdate(detail);
    return detail;
  }
}
