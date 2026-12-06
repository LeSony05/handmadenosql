import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type { EmailTemplateKind } from '@handmade/shared-types';

export type EmailLogDocument = HydratedDocument<EmailLog>;

@Schema({ timestamps: true, collection: 'email_logs' })
export class EmailLog {
  @Prop({ type: String, required: true }) kind!: EmailTemplateKind;
  @Prop({ type: String, required: true, index: true }) to!: string;
  @Prop({ type: String, required: true }) subject!: string;
  @Prop({ type: String, required: true }) encryptedPayload!: string;
  @Prop({ type: String, required: true, default: 'PENDING', index: true }) status!: 'PENDING' | 'SENT' | 'FAILED';
  @Prop({ type: Number, default: 0 }) attempts!: number;
  @Prop({ type: Date, index: true }) nextAttemptAt!: Date;
  @Prop({ type: Date }) sentAt?: Date;
  @Prop({ type: String }) lastError?: string;
  @Prop({ type: Date }) leaseUntil?: Date;
  createdAt?: Date;
}

export const EmailLogSchema = SchemaFactory.createForClass(EmailLog);
EmailLogSchema.index({ status: 1, nextAttemptAt: 1 });
