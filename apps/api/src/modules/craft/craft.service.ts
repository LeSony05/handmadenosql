import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { z } from 'zod';
import { User, type UserDocument } from '../auth/user.schema.js';
import { Order, type OrderDocument } from '../orders/order.schema.js';
import { CustomRequest, type CustomRequestDocument, type CraftQuote } from './custom-request.schema.js';

const RequestInput = z.object({
  productType: z.string().trim().min(2).max(100),
  samplePhotoUrl: z.string().url().refine((url) => /^https:\/\//i.test(url)).optional(),
  size: z.string().trim().min(2).max(100),
  colors: z.array(z.string().trim().min(2).max(60)).min(1).max(6),
  quantity: z.number().int().min(1).max(20),
  personalization: z.string().trim().max(300).optional(),
  desiredDate: z.string().date().optional(),
  note: z.string().trim().max(1000).optional(),
});
const QuoteInput = z.object({
  scope: z.string().trim().min(10).max(1500),
  materialsVnd: z.number().int().nonnegative(),
  laborVnd: z.number().int().nonnegative(),
  goodsVnd: z.number().int().positive(),
  shippingFeeVnd: z.number().int().nonnegative(),
  validUntil: z.string().datetime(),
  estimatedCompletionDate: z.string().date(),
  includedRevisions: z.number().int().min(0).max(10),
});
const CANCELLATION_TERMS = 'Hủy trước khi bắt đầu chế tác: hoàn đủ tiền đã trả. Hủy sau khi bắt đầu: hoàn tiền đã trả trừ chi phí nguyên liệu và công thực tế có chứng từ, tối đa bằng số đã trả. Chủ shop duyệt số hoàn. Lỗi của shop được xử lý theo quyền lợi của khách.';
const MIN_CRAFT_LEAD_DAYS = 3;

function minCraftDateIso(): string {
  const date = new Date(Date.now() + 7 * 3_600_000);
  date.setUTCDate(date.getUTCDate() + MIN_CRAFT_LEAD_DAYS);
  return date.toISOString().slice(0, 10);
}

@Injectable()
export class CraftService {
  constructor(
    @InjectModel(CustomRequest.name) private readonly requests: Model<CustomRequestDocument>,
    @InjectModel(Order.name) private readonly orders: Model<OrderDocument>,
    @InjectModel(User.name) private readonly users: Model<UserDocument>,
  ) {}

  private id(id: string) {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundException('Không tìm thấy yêu cầu');
    return new Types.ObjectId(id);
  }

  async create(raw: unknown, customerId: string, customerEmail: string) {
    const input = RequestInput.safeParse(raw);
    if (!input.success) throw new BadRequestException(input.error.issues[0]?.message ?? 'Yêu cầu không hợp lệ');
    if (input.data.desiredDate && input.data.desiredDate < minCraftDateIso()) {
      throw new BadRequestException(`Ngày mong muốn phải cách hôm nay ít nhất ${MIN_CRAFT_LEAD_DAYS} ngày để thợ chuẩn bị và gia công`);
    }
    const created = await this.requests.create({ customerId, customerEmail, details: input.data,
      status: 'REQUESTED', audit: [{ action: 'REQUESTED', actor: customerId, at: new Date().toISOString() }] });
    return created.toObject();
  }

  private async expireQuotes() {
    await this.requests.updateMany({ status: 'QUOTED', quoteExpiresAt: { $lte: new Date() } }, {
      $set: { status: 'EXPIRED' },
      $push: { audit: { action: 'EXPIRED', actor: 'system', at: new Date().toISOString() } },
    }).exec();
  }

  async list(customerId?: string) {
    await this.expireQuotes();
    return { items: await this.requests.find(customerId ? { customerId } : {}).sort({ createdAt: -1 }).limit(100).lean().exec() };
  }

  async get(id: string, customerId?: string) {
    await this.expireQuotes();
    const doc = await this.requests.findOne({ _id: this.id(id), ...(customerId ? { customerId } : {}) }).lean().exec();
    if (!doc) throw new NotFoundException('Không tìm thấy yêu cầu');
    return doc;
  }

  async quote(id: string, raw: unknown, actorId: string) {
    const input = QuoteInput.safeParse(raw);
    if (!input.success) throw new BadRequestException(input.error.issues[0]?.message ?? 'Báo giá không hợp lệ');
    if (new Date(input.data.validUntil).getTime() <= Date.now()) throw new BadRequestException('Hạn báo giá phải ở tương lai');
    if (input.data.estimatedCompletionDate < minCraftDateIso()) {
      throw new BadRequestException(`Ngày dự kiến hoàn thành phải cách hôm nay ít nhất ${MIN_CRAFT_LEAD_DAYS} ngày`);
    }
    const existing = await this.get(id);
    if (!['REQUESTED', 'QUOTED', 'EXPIRED', 'DEPOSIT_PENDING'].includes(existing.status) || existing.verifiedPaidVnd > 0) {
      throw new ConflictException('Yêu cầu đã bắt đầu thanh toán hoặc chế tác');
    }
    const totalVnd = input.data.goodsVnd + input.data.shippingFeeVnd;
    if (!Number.isSafeInteger(totalVnd)) throw new BadRequestException('Tổng báo giá vượt giới hạn');
    if (input.data.materialsVnd + input.data.laborVnd > input.data.goodsVnd) {
      throw new BadRequestException('Chi phí nguyên liệu và công không được vượt giá sản phẩm');
    }
    const depositVnd = Math.ceil(totalVnd / 2);
    const quote: CraftQuote = { ...input.data, cancellationTerms: CANCELLATION_TERMS,
      version: existing.quoteVersion + 1, totalVnd,
      depositVnd, balanceVnd: totalVnd - depositVnd, createdAt: new Date().toISOString(), createdBy: actorId };
    const updated = await this.requests.findOneAndUpdate({ _id: this.id(id), quoteVersion: existing.quoteVersion,
      status: existing.status, verifiedPaidVnd: 0 }, {
      $set: { status: 'QUOTED', quoteExpiresAt: new Date(input.data.validUntil) },
      $unset: { acceptedQuoteVersion: true },
      $inc: { quoteVersion: 1 }, $push: { quotes: quote,
        audit: { action: 'QUOTED', version: quote.version, actor: actorId, at: quote.createdAt } },
    }, { new: true }).lean().exec();
    if (!updated) throw new ConflictException('Báo giá vừa được cập nhật; vui lòng tải lại');
    return updated;
  }

  async accept(id: string, customerId: string, version: number) {
    const existing = await this.get(id, customerId);
    const quote = existing.quotes.at(-1);
    if (existing.status !== 'QUOTED' || !quote || quote.version !== version ||
      new Date(quote.validUntil).getTime() <= Date.now()) {
      throw new ConflictException('Báo giá không còn hiệu lực; vui lòng yêu cầu báo giá mới');
    }
    const updated = await this.requests.findOneAndUpdate({ _id: this.id(id), customerId,
      status: 'QUOTED', quoteVersion: version, quoteExpiresAt: { $gt: new Date() } }, {
      $set: { status: 'DEPOSIT_PENDING', acceptedQuoteVersion: version },
      $push: { audit: { action: 'ACCEPTED', version, actor: customerId, at: new Date().toISOString() } },
    }, { new: true }).lean().exec();
    if (!updated) throw new ConflictException('Báo giá vừa thay đổi; vui lòng tải lại');
    return updated;
  }

  async reportDeposit(id: string, customerId: string, raw: unknown) {
    const parsed = z.object({ reference: z.string().trim().max(120).optional() }).safeParse(raw ?? {});
    const reference = parsed.success ? parsed.data.reference || undefined : undefined;
    const updated = await this.requests
      .findOneAndUpdate(
        { _id: this.id(id), customerId, status: 'DEPOSIT_PENDING', verifiedPaidVnd: 0 },
        {
          $set: { depositReportedAt: new Date(), ...(reference ? { depositReference: reference } : {}) },
          $push: {
            audit: {
              action: 'DEPOSIT_REPORTED',
              reference: reference ?? 'Chuyển khoản ngân hàng',
              actor: customerId,
              at: new Date().toISOString(),
            },
          },
        },
        { new: true },
      )
      .lean()
      .exec();
    if (updated) return updated;
    await this.get(id, customerId);
    throw new ConflictException('Yêu cầu không ở trạng thái chờ thanh toán cọc');
  }

  async cancelUnpaid(id: string, customerId: string) {
    const updated = await this.requests.findOneAndUpdate({ _id: this.id(id), customerId,
      status: { $in: ['REQUESTED', 'QUOTED', 'EXPIRED', 'DEPOSIT_PENDING'] }, verifiedPaidVnd: 0 }, {
      $set: { status: 'CANCELLED' },
      $push: { audit: { action: 'CANCELLED_UNPAID', actor: customerId, at: new Date().toISOString() } },
    }, { new: true }).lean().exec();
    if (updated) return updated;
    await this.get(id, customerId);
    throw new ConflictException('Yêu cầu đã có khoản thanh toán hoặc không thể hủy trực tiếp');
  }

  async rejectUnpaid(id: string, actorId: string, raw: unknown) {
    const parsed = z.object({ reason: z.string().trim().min(10).max(500) }).safeParse(raw);
    if (!parsed.success) throw new BadRequestException('Cần ghi rõ lý do từ chối');
    const updated = await this.requests.findOneAndUpdate({ _id: this.id(id),
      status: { $in: ['REQUESTED', 'QUOTED', 'EXPIRED'] }, verifiedPaidVnd: 0 }, {
      $set: { status: 'REJECTED' },
      $push: { audit: { action: 'REJECTED', actor: actorId, reason: parsed.data.reason, at: new Date().toISOString() } },
    }, { new: true }).lean().exec();
    if (updated) return updated;
    await this.get(id);
    throw new ConflictException('Yêu cầu đã được chấp nhận hoặc xử lý');
  }

  async confirmDeposit(id: string, actorId: string) {
    const existing = await this.get(id);
    if (existing.status !== 'DEPOSIT_PENDING' || existing.verifiedPaidVnd > 0 || existing.orderCode) {
      throw new ConflictException('Chỉ xác nhận cọc khi yêu cầu đang ở trạng thái chờ thanh toán cọc');
    }
    const quote =
      existing.quotes.find((q) => q.version === existing.acceptedQuoteVersion) ?? existing.quotes.at(-1);
    if (!quote) throw new ConflictException('Không tìm thấy báo giá đã chấp nhận');

    const user = Types.ObjectId.isValid(existing.customerId)
      ? await this.users.findById(existing.customerId).lean().exec()
      : null;
    const saved = user?.addresses?.[0];
    const shippingAddress = saved
      ? {
          recipientName: saved.recipientName,
          phone: saved.phone,
          street: saved.street,
          district: saved.district,
          city: saved.city,
          ward: saved.ward,
          note: saved.note ?? 'Đơn đặt làm riêng',
        }
      : {
          recipientName: user?.fullName || existing.customerEmail,
          phone: user?.phone || '0900000000',
          street: 'Liên hệ xác nhận địa chỉ giao hàng',
          city: 'Đà Lạt',
          note: 'Đơn đặt làm riêng',
        };

    const nowIso = new Date().toISOString();
    const orderCode = `CRAFT-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const quantity = Math.max(1, Number(existing.details.quantity ?? 1));
    const colors = Array.isArray(existing.details.colors) ? existing.details.colors.join(', ') : '';
    const size = String(existing.details.size ?? '');
    const productType = String(existing.details.productType ?? 'Sản phẩm làm riêng');
    const personalization = existing.details.personalization ? String(existing.details.personalization) : '';

    const updated = await this.requests
      .findOneAndUpdate(
        { _id: this.id(id), status: 'DEPOSIT_PENDING', verifiedPaidVnd: 0 },
        {
          $set: {
            status: 'IN_PRODUCTION',
            verifiedPaidVnd: quote.depositVnd,
            productionStartedAt: new Date(),
            orderCode,
          },
          $push: {
            audit: {
              action: 'DEPOSIT_CONFIRMED',
              amountVnd: quote.depositVnd,
              orderCode,
              actor: actorId,
              at: nowIso,
            },
          },
        },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) throw new ConflictException('Yêu cầu vừa được cập nhật; vui lòng tải lại');

    await this.orders.create({
      orderCode,
      userId: existing.customerId,
      customerEmail: existing.customerEmail,
      status: 'CONFIRMED',
      paymentMethod: 'COD',
      paymentStatus: 'PENDING',
      codStatus: 'PENDING',
      codAmountVnd: quote.balanceVnd,
      shippingAddress,
      items: [
        {
          productId: `custom-${existing._id.toString()}`,
          productSlug: 'dat-lam-rieng',
          productCode: orderCode,
          productName: productType,
          productType: 'handmade',
          variantSku: `CUSTOM-${existing._id.toString().slice(-6).toUpperCase()}`,
          variantLabel: [size, colors].filter(Boolean).join(' · ') || 'Theo yêu cầu',
          unitPriceVnd: Math.round(quote.goodsVnd / quantity),
          quantity,
          lineTotalVnd: quote.goodsVnd,
          visualTheme: 'coral',
          customOptions: {
            engravedName: personalization || undefined,
            note: `${quote.scope} · Đã cọc 50%: ${quote.depositVnd.toLocaleString('vi-VN')}đ`,
          },
        },
      ],
      subtotalVnd: quote.goodsVnd,
      shippingFeeVnd: quote.shippingFeeVnd,
      totalVnd: quote.totalVnd,
      inventoryRestored: false,
      statusHistory: [
        {
          status: 'CONFIRMED',
          note: `Đã nhận cọc 50% (${quote.depositVnd.toLocaleString('vi-VN')}đ) từ yêu cầu làm riêng`,
          actorId,
          timestamp: nowIso,
        },
      ],
    });

    return updated;
  }
}
