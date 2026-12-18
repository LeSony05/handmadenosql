import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type RefundTransactionDocument = HydratedDocument<RefundTransaction>;

@Schema({ timestamps: true, collection: 'refund_transactions' })
export class RefundTransaction {
  @Prop({ type: String, required: true, unique: true })
  returnRequestId!: string;

  @Prop({ type: String, required: true, index: true })
  orderCode!: string;

  @Prop({ type: Number, required: true, min: 1 })
  amountVnd!: number;

  @Prop({ type: String, required: true })
  status!: 'SUCCEEDED' | 'FAILED';

  @Prop({ type: String, required: true })
  reference!: string;

  @Prop({ type: String, required: true })
  evidenceUrl!: string;

  @Prop({ type: String, required: true })
  actorId!: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const RefundTransactionSchema = SchemaFactory.createForClass(RefundTransaction);
RefundTransactionSchema.index({ orderCode: 1, reference: 1 }, { unique: true });
