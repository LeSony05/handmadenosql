import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InjectModel, MongooseModule } from '@nestjs/mongoose';
import type { ClientSession, Model } from 'mongoose';
import { VoucherInputSchema, VoucherQuoteInputSchema, type VoucherDto } from '@handmade/shared-types';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { Voucher, type VoucherDocument, VoucherSchema } from './voucher.schema.js';

const DEFAULT_VOUCHERS = [
  {
    code: 'MAYLEN10',
    description: 'Giảm 10% (tối đa 60.000đ) cho đơn từ 150.000đ',
    discountType: 'percent' as const,
    discountValue: 10,
    minOrderVnd: 150000,
    maxDiscountVnd: 60000,
    active: true,
    usedCount: 14,
  },
  {
    code: 'HANDMADE50K',
    description: 'Giảm trực tiếp 50.000đ cho đơn đồ thủ công từ 400.000đ',
    discountType: 'fixed' as const,
    discountValue: 50000,
    minOrderVnd: 400000,
    maxDiscountVnd: 50000,
    active: true,
    usedCount: 8,
  },
  {
    code: 'FREESHIP30',
    description: 'Hỗ trợ 30.000đ phí vận chuyển cho đơn từ 200.000đ',
    discountType: 'fixed' as const,
    discountValue: 30000,
    minOrderVnd: 200000,
    maxDiscountVnd: 30000,
    active: true,
    usedCount: 22,
  },
];

function toDto(doc: Voucher & { _id: unknown }): VoucherDto {
  return {
    id: String(doc._id),
    code: doc.code,
    description: doc.description,
    discountType: doc.discountType,
    discountValue: doc.discountValue,
    minOrderVnd: doc.minOrderVnd,
    maxDiscountVnd: doc.maxDiscountVnd ?? doc.discountValue,
    active: Boolean(doc.active),
    usedCount: doc.usedCount ?? 0,
    startsAt: doc.startsAt?.toISOString(),
    expiresAt: doc.expiresAt?.toISOString(),
    usageLimit: doc.usageLimit,
    perUserLimit: doc.perUserLimit,
  };
}

@Injectable()
export class VouchersService {
  private seeded = false;

  constructor(
    @InjectModel(Voucher.name)
    private readonly voucherModel: Model<VoucherDocument>,
  ) {}

  private async ensureSeeded(): Promise<void> {
    if (this.seeded) return;
    const count = await this.voucherModel.countDocuments().exec();
    if (count === 0) {
      await this.voucherModel.insertMany(DEFAULT_VOUCHERS).catch(() => undefined);
    }
    this.seeded = true;
  }

  async list(activeOnly = false): Promise<VoucherDto[]> {
    await this.ensureSeeded();
    const filter = activeOnly ? { active: true } : {};
    const docs = await this.voucherModel.find(filter).sort({ createdAt: -1 }).lean().exec();
    return docs.map(toDto);
  }

  async create(body: unknown): Promise<VoucherDto> {
    await this.ensureSeeded();
    const parsed = VoucherInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({
      message: 'Dữ liệu mã giảm giá không hợp lệ',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    const { code, discountType, discountValue, minOrderVnd } = parsed.data;
    const maxDiscountVnd = parsed.data.maxDiscountVnd ?? (discountType === 'fixed' ? discountValue : 100000);

    try {
      const created = await this.voucherModel.create({
        code,
        description:
          parsed.data.description ||
          (discountType === 'percent'
            ? `Giảm ${discountValue}% cho đơn hàng Mây & Len`
            : `Giảm ${discountValue.toLocaleString('vi-VN')}đ cho đơn hàng Mây & Len`),
        discountType,
        discountValue,
        minOrderVnd,
        maxDiscountVnd,
        startsAt: parsed.data.startsAt ? new Date(parsed.data.startsAt) : undefined,
        expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : undefined,
        usageLimit: parsed.data.usageLimit,
        perUserLimit: parsed.data.perUserLimit,
        active: true,
        usedCount: 0,
      });
      return toDto(created.toObject());
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
        throw new ConflictException(`Mã giảm giá "${code}" đã tồn tại`);
      }
      throw error;
    }
  }

  async toggleActive(id: string): Promise<VoucherDto> {
    const doc = await this.voucherModel.findById(id).exec();
    if (!doc) throw new NotFoundException('Không tìm thấy mã giảm giá');
    doc.active = !doc.active;
    await doc.save();
    return toDto(doc.toObject());
  }

  async remove(id: string): Promise<{ deleted: boolean }> {
    const res = await this.voucherModel.findByIdAndDelete(id).exec();
    if (!res) throw new NotFoundException('Không tìm thấy mã giảm giá');
    return { deleted: true };
  }

  async validate(codeInput: string, subtotalVnd: number, session?: ClientSession): Promise<{
    valid: boolean;
    message: string;
    voucher?: VoucherDto;
    discountVnd: number;
    finalTotalVnd: number;
  }> {
    await this.ensureSeeded();
    const normalized = codeInput.trim().toUpperCase();
    const safeSubtotal = Math.max(0, Number(subtotalVnd) || 0);
    if (!normalized) {
      return {
        valid: false,
        message: 'Vui lòng nhập mã giảm giá',
        discountVnd: 0,
        finalTotalVnd: safeSubtotal,
      };
    }

    const doc = await this.voucherModel.findOne({ code: normalized }).session(session ?? null).lean().exec();
    if (!doc || !doc.active) {
      return {
        valid: false,
        message: `Mã "${normalized}" không tồn tại hoặc đã ngừng áp dụng`,
        discountVnd: 0,
        finalTotalVnd: safeSubtotal,
      };
    }
    const now = Date.now();
    if ((doc.startsAt && doc.startsAt.getTime() > now) ||
        (doc.expiresAt && doc.expiresAt.getTime() <= now) ||
        (doc.usageLimit && doc.usedCount >= doc.usageLimit)) {
      return { valid: false, message: 'Mã giảm giá chưa có hiệu lực, đã hết hạn hoặc hết lượt', discountVnd: 0, finalTotalVnd: safeSubtotal };
    }
    if (safeSubtotal < doc.minOrderVnd) {
      return {
        valid: false,
        message: `Mã "${normalized}" áp dụng cho đơn tối thiểu ${doc.minOrderVnd.toLocaleString('vi-VN')}đ`,
        voucher: toDto(doc),
        discountVnd: 0,
        finalTotalVnd: safeSubtotal,
      };
    }

    const rawDiscount =
      doc.discountType === 'percent'
        ? Math.round((safeSubtotal * doc.discountValue) / 100 / 1000) * 1000
        : doc.discountValue;
    const discountVnd = Math.min(safeSubtotal, rawDiscount, doc.maxDiscountVnd ?? rawDiscount);

    return {
      valid: true,
      message: `Áp dụng thành công mã ${doc.code} (-${discountVnd.toLocaleString('vi-VN')}đ)`,
      voucher: toDto(doc),
      discountVnd,
      finalTotalVnd: Math.max(0, safeSubtotal - discountVnd),
    };
  }

  async claim(codeInput: string, userId: string, orderCode: string, subtotalVnd: number, session?: ClientSession): Promise<boolean> {
    const now = new Date();
    const result = await this.voucherModel.findOneAndUpdate({
      code: codeInput.trim().toUpperCase(), active: true, minOrderVnd: { $lte: subtotalVnd },
      $and: [
        { $or: [{ startsAt: { $exists: false } }, { startsAt: { $lte: now } }] },
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
      ],
      $expr: { $and: [
        { $lt: ['$usedCount', { $ifNull: ['$usageLimit', Number.MAX_SAFE_INTEGER] }] },
        { $lt: [{ $size: { $filter: { input: { $ifNull: ['$usages', []] }, as: 'usage', cond: { $eq: ['$$usage.userId', userId] } } } },
          { $ifNull: ['$perUserLimit', Number.MAX_SAFE_INTEGER] }] },
      ] },
    }, { $inc: { usedCount: 1 }, $push: { usages: { userId, orderCode } } }, { new: true, session }).lean().exec();
    return Boolean(result);
  }

  async release(codeInput: string, orderCode: string, session?: ClientSession): Promise<void> {
    await this.voucherModel.updateOne(
      { code: codeInput.trim().toUpperCase(), 'usages.orderCode': orderCode },
      { $inc: { usedCount: -1 }, $pull: { usages: { orderCode } } },
      { session },
    ).exec();
  }
}

@Controller('vouchers')
export class VouchersController {
  constructor(
    @Inject(VouchersService)
    private readonly vouchersService: VouchersService,
    @Inject(AuthService) private readonly auth: AuthService,
  ) {}

  @Get()
  async list(@Query('activeOnly') activeOnly?: string) {
    const items = await this.vouchersService.list(activeOnly === 'true');
    return { items };
  }

  @Post()
  async create(@Body() body: Record<string, unknown>, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.create(body);
  }

  @Patch(':id/toggle')
  async toggle(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.toggleActive(id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    await this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.remove(id);
  }

  @Post('validate')
  async validate(@Body() body: unknown) {
    const parsed = VoucherQuoteInputSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException({
      message: 'Thông tin kiểm tra mã giảm giá không hợp lệ',
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
    return this.vouchersService.validate(parsed.data.code, parsed.data.subtotalVnd);
  }
}

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: Voucher.name, schema: VoucherSchema }])],
  controllers: [VouchersController],
  providers: [VouchersService],
  exports: [VouchersService],
})
export class VouchersModule {}
