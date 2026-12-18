import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type CodSettlementDocument = HydratedDocument<CodSettlement>;

@Schema({ timestamps: true, collection: 'cod_settlements' })
export class CodSettlement {
  @Prop({ type: String, required: true, unique: true }) orderCode!: string;
  @Prop({ type: Number, required: true, min: 0 }) collectedVnd!: number;
  @Prop({ type: Number, required: true, min: 0 }) feeVnd!: number;
  @Prop({ type: Number, required: true, min: 0 }) remittedVnd!: number;
  @Prop({ type: Number, required: true }) differenceVnd!: number;
  @Prop({ type: String, required: true }) reference!: string;
  @Prop({ type: String, required: true }) actorId!: string;
  @Prop({ type: String }) note?: string;
  createdAt?: Date;
}

export const CodSettlementSchema = SchemaFactory.createForClass(CodSettlement);
