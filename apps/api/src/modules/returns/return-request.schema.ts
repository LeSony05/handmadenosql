import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type { ReturnRequestKindSchema, ReturnRequestStatusSchema, ReturnAuditEntrySchema } from '@handmade/shared-types';
import type { z } from 'zod';

export type ReturnRequestDocument = HydratedDocument<ReturnRequestRecord>;

@Schema({ timestamps: true, collection: 'return_requests' })
export class ReturnRequestRecord {
  @Prop({ type: String, required: true, index: true }) orderCode!: string;
  @Prop({ type: String, required: true, index: true }) userId!: string;
  @Prop({ type: String, required: true }) kind!: z.infer<typeof ReturnRequestKindSchema>;
  @Prop({ type: String, required: true }) status!: z.infer<typeof ReturnRequestStatusSchema>;
  @Prop({ type: String, required: true }) reason!: string;
  @Prop({ type: String, required: true }) detail!: string;
  @Prop({ type: [Object], default: [] }) items!: Array<{ productSlug: string; variantSku?: string;
    orderLineIndex?: number; quantity: number }>;
  @Prop({ type: [String], default: [] }) photoUrls!: string[];
  @Prop({ type: String, unique: true, sparse: true }) activeKey?: string;
  @Prop({ type: String }) rejectionReason?: string;
  @Prop({ type: String }) refundReference?: string;
  @Prop({ type: Number }) refundAmountVnd?: number;
  @Prop({ type: String }) refundEvidenceUrl?: string;
  @Prop({ type: [Object], default: [] }) auditTrail!: z.infer<typeof ReturnAuditEntrySchema>[];
  createdAt?: Date;
  updatedAt?: Date;
}

export const ReturnRequestSchema = SchemaFactory.createForClass(ReturnRequestRecord);
