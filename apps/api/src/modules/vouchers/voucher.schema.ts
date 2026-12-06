import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type VoucherDocument = HydratedDocument<Voucher>;

@Schema({ timestamps: true, collection: 'ma_giam_gia' })
export class Voucher {
  @Prop({ type: String, required: true, unique: true, uppercase: true, trim: true, index: true })
  code!: string;

  @Prop({ type: String, required: true, trim: true })
  description!: string;

  @Prop({ type: String, enum: ['percent', 'fixed'], required: true, default: 'percent' })
  discountType!: 'percent' | 'fixed';

  @Prop({ type: Number, required: true, min: 1 })
  discountValue!: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  minOrderVnd!: number;

  @Prop({ type: Number, required: false, default: 100000 })
  maxDiscountVnd?: number;

  @Prop({ type: Boolean, required: true, default: true })
  active!: boolean;

  @Prop({ type: Number, required: true, default: 0 })
  usedCount!: number;

  @Prop({ type: Number, min: 1 })
  usageLimit?: number;

  @Prop({ type: Number, min: 1 })
  perUserLimit?: number;

  @Prop({ type: Date })
  startsAt?: Date;

  @Prop({ type: Date })
  expiresAt?: Date;

  @Prop({ type: [Object], default: [] })
  usages!: Array<{ userId: string; orderCode: string }>;
}

export const VoucherSchema = SchemaFactory.createForClass(Voucher);
