import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type {
  CartItemSnapshot,
  CraftingAssignment,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentEvent,
  PaymentMethod,
  PaymentStatus,
  ShippingAddress,
  ShippingSelection,
  DeliveryAssignment,
  CodStatus,
} from '@handmade/shared-types';

export type OrderDocument = HydratedDocument<Order>;

@Schema({ timestamps: true, collection: 'don_hang' })
export class Order {
  @Prop({ type: String, required: true, unique: true, index: true })
  orderCode!: string;

  @Prop({ type: String })
  idempotencyKey?: string;

  @Prop({ type: String })
  requestFingerprint?: string;

  @Prop({ type: String, required: false, index: true })
  userId?: string;

  @Prop({ type: String, required: false, index: true })
  guestSessionId?: string;

  @Prop({ type: String, required: false })
  customerEmail?: string;

  @Prop({ type: String, required: true, default: 'PENDING', index: true })
  status!: OrderStatus;

  @Prop({ type: String, required: true, default: 'COD' })
  paymentMethod!: PaymentMethod;

  @Prop({ type: String })
  paymentStatus?: PaymentStatus;

  @Prop({ type: String })
  paymentTransactionNo?: string;

  @Prop({ type: Date, index: true })
  paymentExpiresAt?: Date;

  @Prop({ type: String })
  paymentBankCode?: string;

  @Prop({ type: String })
  paymentPayDate?: string;

  @Prop({ type: String })
  paymentResponseCode?: string;

  @Prop({ type: String, index: true })
  paymentException?: 'LATE_PAID_REFUND_PENDING' | 'AMOUNT_MISMATCH';

  @Prop({ type: [Object], default: [] })
  paymentEvents?: PaymentEvent[];

  @Prop({ type: Object, required: true })
  shippingAddress!: ShippingAddress;

  @Prop({ type: Object })
  shipping?: ShippingSelection;

  @Prop({ type: Object })
  deliveryAssignedTo?: DeliveryAssignment;

  @Prop({ type: [String], default: [] })
  shippingEventKeys!: string[];

  @Prop({ type: String })
  codStatus?: CodStatus;

  @Prop({ type: Date })
  codCollectedAt?: Date;

  @Prop({ type: Date })
  codRemittedAt?: Date;

  @Prop({ type: Number, min: 0 })
  codAmountVnd?: number;

  @Prop({ type: Number, min: 0 })
  codCollectedVnd?: number;

  @Prop({ type: Number, min: 0 }) codFeeVnd?: number;
  @Prop({ type: Number, min: 0 }) codRemittedVnd?: number;
  @Prop({ type: Number }) codDifferenceVnd?: number;
  @Prop({ type: String }) codReconciliationReference?: string;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  refundedVnd!: number;

  @Prop({ type: [Object], required: true })
  items!: CartItemSnapshot[];

  @Prop({ type: [Object], default: [] })
  costSnapshots?: Array<{ variantSku: string; unitCostVnd: number | null; quantity: number; totalCostVnd: number | null }>;

  @Prop({ type: Number, required: true, min: 0 })
  subtotalVnd!: number;

  @Prop({ type: Number, min: 0 })
  discountVnd?: number;

  @Prop({ type: String })
  voucherCode?: string;

  @Prop({ type: Number, required: true, min: 0 })
  shippingFeeVnd!: number;

  @Prop({ type: Number, required: true, min: 0 })
  totalVnd!: number;

  @Prop({ type: Boolean, required: true, default: false })
  inventoryRestored!: boolean;

  @Prop({ type: [String], default: [] })
  returnedRestockedRequestIds?: string[];

  @Prop({ type: [Object], default: [] })
  statusHistory!: OrderStatusHistoryEntry[];

  @Prop({ type: Object, required: false })
  craftingAssignedTo?: CraftingAssignment;

  @Prop({ type: String })
  trackingNumber?: string;

  createdAt?: Date;
  updatedAt?: Date;
}

export const OrderSchema = SchemaFactory.createForClass(Order);
OrderSchema.index({ userId: 1, createdAt: -1 });
OrderSchema.index({ status: 1, createdAt: -1 });
OrderSchema.index({ 'deliveryAssignedTo.driverId': 1, status: 1, createdAt: -1 });
OrderSchema.index({ paymentMethod: 1, paymentStatus: 1, status: 1, paymentExpiresAt: 1 });
OrderSchema.index({ userId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } });
OrderSchema.index({ guestSessionId: 1, idempotencyKey: 1 }, { unique: true,
  partialFilterExpression: { guestSessionId: { $type: 'string' }, idempotencyKey: { $type: 'string' } } });
