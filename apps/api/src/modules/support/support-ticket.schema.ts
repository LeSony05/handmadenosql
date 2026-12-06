import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type { SupportTicketStatusSchema, SupportTicketTypeSchema } from '@handmade/shared-types';
import type { z } from 'zod';

export type SupportTicketDocument = HydratedDocument<SupportTicketRecord>;
@Schema({ timestamps: true, collection: 'phieu_ho_tro' })
export class SupportTicketRecord {
  @Prop({ type: String, required: true, trim: true }) name!: string;
  @Prop({ type: String, required: true, trim: true, lowercase: true, index: true }) email!: string;
  @Prop({ required: true, type: String }) type!: z.infer<typeof SupportTicketTypeSchema>;
  @Prop({ type: String, required: true, trim: true }) subject!: string;
  @Prop({ type: String, required: true, trim: true }) message!: string;
  @Prop({ type: String }) orderCode?: string;
  @Prop({ required: true, type: String, default: 'OPEN', index: true }) status!: z.infer<typeof SupportTicketStatusSchema>;
  createdAt!: Date;
  updatedAt!: Date;
}
export const SupportTicketRecordSchema = SchemaFactory.createForClass(SupportTicketRecord);
SupportTicketRecordSchema.index({ createdAt: -1 });
