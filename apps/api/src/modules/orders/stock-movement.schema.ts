import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';

export type StockMovementDocument = HydratedDocument<StockMovement>;

@Schema({ timestamps: true, collection: 'stock_movements' })
export class StockMovement {
  @Prop({ type: String, required: true, unique: true }) movementId!: string;
  @Prop({ type: String, required: true, index: true }) productSlug!: string;
  @Prop({ type: String }) variantSku?: string;
  @Prop({ type: String }) dyeLot?: string;
  @Prop({ type: String, index: true }) orderCode?: string;
  @Prop({ type: Number, required: true }) quantityDelta!: number;
  @Prop({ type: String, required: true }) type!: 'RESERVE' | 'RELEASE' | 'RETURN_RECEIPT' | 'ADJUSTMENT' | 'PURCHASE_RECEIPT';
  @Prop({ type: String, required: true }) actor!: string;
  @Prop({ type: String, required: true }) reason!: string;
  createdAt?: Date;
  updatedAt?: Date;
}

export const StockMovementSchema = SchemaFactory.createForClass(StockMovement);
StockMovementSchema.index({ orderCode: 1, createdAt: 1 });
