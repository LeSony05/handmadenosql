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
import type { Model } from 'mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { AuthService } from '../auth/auth.service.js';
import { Voucher, type VoucherDocument, VoucherSchema } from './voucher.schema.js';

export interface VoucherDto {
  id: string;
  code: string;
  description: string;
  discountType: 'percent' | 'fixed';
  discountValue: number;
  minOrderVnd: number;
  maxDiscountVnd: number;
  active: boolean;
  usedCount: number;
}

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

  async create(body: {
    code?: string;
    description?: string;
    discountType?: 'percent' | 'fixed';
    discountValue?: number;
    minOrderVnd?: number;
    maxDiscountVnd?: number;
  }): Promise<VoucherDto> {
    await this.ensureSeeded();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('Dữ liệu mã giảm giá không hợp lệ');
    }
    const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
    if (!/^[A-Z0-9_-]{3,40}$/.test(code)) {
      throw new BadRequestException('Mã giảm giá cần 3–40 ký tự (A-Z, 0-9, _ hoặc -)');
    }
    if (body.discountType !== 'fixed' && body.discountType !== 'percent') {
      throw new BadRequestException('Loại giảm giá không hợp lệ');
    }
    const discountType = body.discountType;
    const discountValue = Number(body.discountValue ?? 0);
    const minOrderVnd = Number(body.minOrderVnd ?? 0);
    const maxDiscountVnd = Number(body.maxDiscountVnd ?? 100000);
    if (!Number.isInteger(discountValue) || discountValue <= 0) {
      throw new BadRequestException('Giá trị giảm phải là số nguyên lớn hơn 0');
    }
    if (discountType === 'percent' && discountValue > 80) {
      throw new BadRequestException('Giảm theo phần trăm tối đa 80%');
    }
    if (!Number.isInteger(minOrderVnd) || minOrderVnd < 0 ||
      !Number.isInteger(maxDiscountVnd) || maxDiscountVnd <= 0) {
      throw new BadRequestException('Giá trị đơn tối thiểu và mức giảm tối đa phải là số nguyên hợp lệ');
    }
    if (body.description !== undefined && typeof body.description !== 'string') {
      throw new BadRequestException('Mô tả mã giảm giá không hợp lệ');
    }

    try {
      const created = await this.voucherModel.create({
        code,
        description:
          (body.description ?? '').trim() ||
          (discountType === 'percent'
            ? `Giảm ${discountValue}% cho đơn hàng Mây & Len`
            : `Giảm ${discountValue.toLocaleString('vi-VN')}đ cho đơn hàng Mây & Len`),
        discountType,
        discountValue,
        minOrderVnd,
        maxDiscountVnd: Math.max(discountValue, maxDiscountVnd),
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

  async validate(codeInput: string, subtotalVnd: number): Promise<{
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

    const doc = await this.voucherModel.findOne({ code: normalized }).lean().exec();
    if (!doc || !doc.active) {
      return {
        valid: false,
        message: `Mã "${normalized}" không tồn tại hoặc đã ngừng áp dụng`,
        discountVnd: 0,
        finalTotalVnd: safeSubtotal,
      };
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

  async incrementUsedCount(codeInput: string): Promise<void> {
    const normalized = codeInput.trim().toUpperCase();
    if (!normalized) return;
    await this.voucherModel.updateOne({ code: normalized }, { $inc: { usedCount: 1 } }).exec();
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
    this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.create(body as Parameters<VouchersService['create']>[0]);
  }

  @Patch(':id/toggle')
  async toggle(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.toggleActive(id);
  }

  @Delete(':id')
  async remove(@Param('id') id: string, @Headers('authorization') authorization?: string) {
    this.auth.authenticate(authorization, 'admin');
    return this.vouchersService.remove(id);
  }

  @Post('validate')
  async validate(@Body() body: { code?: string; subtotalVnd?: number }) {
    return this.vouchersService.validate(body.code ?? '', Number(body.subtotalVnd ?? 0));
  }
}

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: Voucher.name, schema: VoucherSchema }])],
  controllers: [VouchersController],
  providers: [VouchersService],
  exports: [VouchersService],
})
export class VouchersModule {}
