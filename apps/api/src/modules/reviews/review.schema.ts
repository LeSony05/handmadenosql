import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type ReviewDocument = HydratedDocument<Review>;

@Schema({ timestamps: true, collection: 'danh_gia' })
export class Review {
  @Prop({ type: String, required: true, index: true })
  productSlug!: string;

  @Prop({ type: String, required: true })
  productName!: string;

  @Prop({ type: String, required: true, index: true })
  orderCode!: string;

  @Prop({ type: String, required: true })
  authorName!: string;

  @Prop({ type: Number, required: true, min: 1, max: 5, index: true })
  rating!: number;

  @Prop({ type: String, required: true })
  comment!: string;

  @Prop({ type: String })
  title?: string;

  @Prop({ type: String, index: true })
  userId?: string;

  @Prop({ type: String })
  voucherOrderCode?: string;

  @Prop({ type: String, required: false })
  variantLabel?: string;

  @Prop({ type: [String], default: [] })
  photos!: string[];

  @Prop({ type: Boolean, required: true, default: true })
  verifiedPurchase!: boolean;

  @Prop({ type: String, required: false })
  reply?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);
ReviewSchema.index({ productSlug: 1, createdAt: -1 });
ReviewSchema.index({ orderCode: 1, productSlug: 1 }, { unique: true });
