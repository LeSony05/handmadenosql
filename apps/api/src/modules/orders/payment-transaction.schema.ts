import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type PaymentTransactionDocument = HydratedDocument<PaymentTransaction>;

@Schema({ timestamps: true, collection: 'payment_transactions' })
export class PaymentTransaction {
  @Prop({ type: String, required: true, unique: true })
  gatewayEventKey!: string;

  @Prop({ type: String, required: true, index: true })
  orderCode!: string;

  @Prop({ type: String, required: true })
  transactionNo!: string;

  @Prop({ type: Number, required: true, min: 0 })
  amountVnd!: number;

  @Prop({ type: String, required: true })
  source!: 'IPN' | 'QUERYDR';

  @Prop({ type: String, required: true })
  result!: 'PAID' | 'FAILED' | 'LATE_PAID' | 'INVALID_AMOUNT';

  @Prop({ type: String })
  responseCode?: string;

  @Prop({ type: String })
  payDate?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const PaymentTransactionSchema = SchemaFactory.createForClass(PaymentTransaction);
PaymentTransactionSchema.index({ orderCode: 1, createdAt: -1 });
