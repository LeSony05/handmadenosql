import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type CustomRequestDocument = HydratedDocument<CustomRequest>;
export type CustomRequestStatus = 'REQUESTED' | 'QUOTED' | 'DEPOSIT_PENDING' | 'IN_PRODUCTION' |
  'REVIEW_PENDING' | 'BALANCE_PENDING' | 'READY' | 'CLOSED' | 'CANCELLED' | 'REJECTED' | 'EXPIRED';

export interface CraftQuote {
  version: number;
  scope: string;
  materialsVnd: number;
  laborVnd: number;
  goodsVnd: number;
  shippingFeeVnd: number;
  totalVnd: number;
  depositVnd: number;
  balanceVnd: number;
  validUntil: string;
  estimatedCompletionDate: string;
  includedRevisions: number;
  cancellationTerms: string;
  createdAt: string;
  createdBy: string;
}

@Schema({ collection: 'custom_requests', timestamps: true })
export class CustomRequest {
  @Prop({ type: String, required: true, index: true }) customerId!: string;
  @Prop({ type: String, required: true }) customerEmail!: string;
  @Prop({ type: Object, required: true }) details!: Record<string, unknown>;
  @Prop({ type: String, required: true, default: 'REQUESTED', index: true }) status!: CustomRequestStatus;
  @Prop({ type: [Object], default: [] }) quotes!: CraftQuote[];
  @Prop({ type: Number, default: 0 }) quoteVersion!: number;
  @Prop({ type: Date, index: true }) quoteExpiresAt?: Date;
  @Prop({ type: Number }) acceptedQuoteVersion?: number;
  @Prop({ type: Number, default: 0 }) verifiedPaidVnd!: number;
  @Prop({ type: [Object], default: [] }) audit!: Array<Record<string, unknown>>;
  @Prop({ type: Date }) depositReportedAt?: Date;
  @Prop({ type: String }) depositReference?: string;
  @Prop({ type: Date }) productionStartedAt?: Date;
  @Prop({ type: String }) orderCode?: string;
}

export const CustomRequestSchema = SchemaFactory.createForClass(CustomRequest);
CustomRequestSchema.index({ customerId: 1, createdAt: -1 });
