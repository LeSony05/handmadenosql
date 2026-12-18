import { z } from 'zod';
import { ProductTypeSchema, VisualThemeSchema } from './catalog.js';

// --- Stage 6: Auth & Redis Cart Contracts ---

export const UserRoleSchema = z.enum(['customer', 'artisan', 'delivery', 'admin', 'owner', 'order_staff', 'stock_staff']);
export type UserRole = z.infer<typeof UserRoleSchema>;

const PhoneSchema = z.string().trim().regex(/^(?:\+84|0)[35789][0-9]{8}$/, 'Số điện thoại Việt Nam không hợp lệ');
const EmailSchema = z.string().trim().max(254).email('Email không hợp lệ').toLowerCase();
const PasswordSchema = z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự').max(128, 'Mật khẩu tối đa 128 ký tự');

export const CustomOptionsSchema = z.object({
  engravedName: z
    .string()
    .trim()
    .max(25, 'Tên thêu tối đa 25 ký tự để đảm bảo tính thẩm mỹ')
    .optional(),
  embroideryColor: z.string().trim().max(60).optional(),
  dressColor: z.string().trim().max(60).optional(),
  note: z.string().trim().max(300).optional(),
});
export type CustomOptions = z.infer<typeof CustomOptionsSchema>;

export const RegisterInputSchema = z.object({
  fullName: z.string().trim().min(2, 'Họ và tên cần ít nhất 2 ký tự').max(100),
  email: EmailSchema,
  password: PasswordSchema,
  phone: PhoneSchema.optional(),
});
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

export const LoginInputSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128, 'Mật khẩu tối đa 128 ký tự'),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;
export const VerifyStaffMfaInputSchema = z.object({
  challengeId: z.string().uuid(),
  code: z.string().regex(/^[0-9]{6}$/),
});

export const VerifyEmailInputSchema = z.object({ token: z.string().min(32).max(256) });
export const ResendVerificationInputSchema = z.object({ email: EmailSchema });
export const ForgotPasswordInputSchema = ResendVerificationInputSchema;
export const ResetPasswordInputSchema = z.object({ token: z.string().min(32).max(256), newPassword: PasswordSchema });
export const ChangePasswordInputSchema = z.object({ currentPassword: z.string().min(1), newPassword: PasswordSchema });
export const RefreshTokenInputSchema = z.object({ refreshToken: z.string().min(32) });
export const PublicOrderLookupSchema = z.object({
  orderCode: z.string().trim().min(8).max(80),
  email: EmailSchema,
});
export const PublicOrderVerifySchema = PublicOrderLookupSchema.extend({
  otp: z.string().regex(/^[0-9]{6}$/),
});

export const UserProfileSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  role: UserRoleSchema,
  emailVerified: z.boolean().optional(),
  status: z.enum(['active', 'blocked']).default('active'),
  createdAt: z.string().optional(),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

export const AuthSessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  expiresInSeconds: z.number().int().positive(),
  user: UserProfileSchema,
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;

export const CartItemInputSchema = z.object({
  productSlug: z.string().trim().min(1, 'Slug sản phẩm không được để trống'),
  variantSku: z.string().trim().min(1).optional(),
  quantity: z.number().int('Số lượng phải là số nguyên').min(1, 'Số lượng tối thiểu là 1').max(99),
  customOptions: CustomOptionsSchema.optional(),
});
export type CartItemInput = z.infer<typeof CartItemInputSchema>;
export const SetCartLineQuantitySchema = CartItemInputSchema.extend({
  variantSku: z.string().trim().min(1),
  quantity: z.number().int().min(0).max(99),
});

export const CartItemSnapshotSchema = z.object({
  productId: z.string().min(1),
  productSlug: z.string().min(1),
  productCode: z.string().min(1),
  productName: z.string().min(1),
  productType: ProductTypeSchema.optional(),
  variantSku: z.string().min(1),
  variantLabel: z.string().min(1),
  dyeLot: z.string().optional(),
  unitPriceVnd: z.number().int().nonnegative(),
  quantity: z.number().int().min(1),
  lineTotalVnd: z.number().int().nonnegative(),
  discountAllocatedVnd: z.number().int().nonnegative().optional(),
  netLineTotalVnd: z.number().int().nonnegative().optional(),
  visualTheme: VisualThemeSchema.default('coral'),
  customOptions: CustomOptionsSchema.optional(),
});
export type CartItemSnapshot = z.infer<typeof CartItemSnapshotSchema>;

export const CartSnapshotSchema = z.object({
  ownerType: z.enum(['guest', 'user']),
  ownerId: z.string().min(1),
  redisKey: z.string().min(1),
  ttlSeconds: z.number().int().positive(),
  items: z.array(CartItemSnapshotSchema),
  itemCount: z.number().int().nonnegative(),
  subtotalVnd: z.number().int().nonnegative(),
  shippingFeeVnd: z.number().int().nonnegative(),
  totalVnd: z.number().int().nonnegative(),
});
export type CartSnapshot = z.infer<typeof CartSnapshotSchema>;

export const MergeCartInputSchema = z.object({
  guestSessionId: z.string().trim().min(1),
  userId: z.string().trim().min(1),
});
export type MergeCartInput = z.infer<typeof MergeCartInputSchema>;

// --- Stage 7: Orders & Atomic Inventory Contracts ---

export const OrderStatusSchema = z.enum([
  'PENDING',
  'CONFIRMED',
  'CRAFTING',
  'PACKAGING',
  'SHIPPING',
  'DELIVERED',
  'DELIVERY_FAILED',
  'RETURNED',
  'COMPLETED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', CRAFTING: 'Đang chế tác',
  PACKAGING: 'Đang đóng gói', SHIPPING: 'Đang giao hàng', DELIVERED: 'Đã giao hàng',
  DELIVERY_FAILED: 'Giao chưa thành công', RETURNED: 'Đã hoàn hàng',
  COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy',
};
export function orderStatusLabel(status: string): string {
  const parsed = OrderStatusSchema.safeParse(status);
  return parsed.success ? ORDER_STATUS_LABELS[parsed.data] : status;
}

export const ORDER_TRANSITIONS: Readonly<Record<OrderStatus, readonly OrderStatus[]>> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['CRAFTING', 'PACKAGING', 'CANCELLED'],
  CRAFTING: ['PACKAGING', 'CANCELLED'],
  PACKAGING: ['SHIPPING'],
  SHIPPING: ['DELIVERED', 'DELIVERY_FAILED', 'RETURNED'],
  DELIVERY_FAILED: ['SHIPPING', 'DELIVERED', 'RETURNED'],
  DELIVERED: ['COMPLETED'],
  RETURNED: [],
  COMPLETED: [],
  CANCELLED: [],
};

export const IdempotencyKeySchema = z.string().uuid().refine((value) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value), 'Idempotency-Key phải là UUID v4');

export const VoucherCodeSchema = z.string().trim().toUpperCase()
  .regex(/^[A-Z0-9_-]{3,40}$/, 'Mã giảm giá không hợp lệ');
export const VoucherInputSchema = z.object({
  code: VoucherCodeSchema,
  description: z.string().trim().max(300).optional(),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.number().int().positive(),
  minOrderVnd: z.number().int().nonnegative().default(0),
  maxDiscountVnd: z.number().int().positive().optional(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  usageLimit: z.number().int().positive().optional(),
  perUserLimit: z.number().int().positive().optional(),
}).superRefine((voucher, context) => {
  if (voucher.discountType === 'percent' && voucher.discountValue > 80) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['discountValue'], message: 'Giảm tối đa 80%' });
  }
  if (voucher.startsAt && voucher.expiresAt && voucher.startsAt >= voucher.expiresAt) {
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['expiresAt'], message: 'Ngày hết hạn phải sau ngày bắt đầu' });
  }
});
export type VoucherInput = z.infer<typeof VoucherInputSchema>;
export const VoucherQuoteInputSchema = z.object({
  code: z.string().trim().max(40),
  subtotalVnd: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});
export const VoucherSchema = z.object({
  id: z.string(),
  code: VoucherCodeSchema,
  description: z.string(),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.number().int().positive(),
  minOrderVnd: z.number().int().nonnegative(),
  maxDiscountVnd: z.number().int().positive(),
  startsAt: z.string().datetime().optional(),
  expiresAt: z.string().datetime().optional(),
  usageLimit: z.number().int().positive().optional(),
  perUserLimit: z.number().int().positive().optional(),
  active: z.boolean(),
  usedCount: z.number().int().nonnegative(),
});
export type VoucherDto = z.infer<typeof VoucherSchema>;

export const PaymentMethodSchema = z.enum(['COD', 'VNPAY_QR']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;
export const CarrierCodeSchema = z.enum(['STANDARD', 'EXPRESS', 'GHN']);
export type CarrierCode = z.infer<typeof CarrierCodeSchema>;
export const ShippingSelectionSchema = z.object({
  carrierCode: CarrierCodeSchema,
  carrierName: z.string().min(1),
  serviceName: z.string().min(1),
  trackingNumber: z.string().min(3).max(80).optional(),
  estimatedDeliveryDate: z.string().date(),
  deliveryAttempts: z.number().int().nonnegative().default(0),
  redeliveryScheduledFor: z.string().datetime().optional(),
  redeliveryConfirmedAt: z.string().datetime().optional(),
  redeliveryFeeVnd: z.number().int().nonnegative().optional(),
  lastDeliveryFailureReason: z.string().max(300).optional(),
  deliveredAt: z.string().datetime().optional(),
  returnedAt: z.string().datetime().optional(),
  returnReceiptNote: z.string().min(10).max(300).optional(),
  trackingEvents: z.array(z.object({ status: z.string().min(1), time: z.string().datetime(), description: z.string().optional() })).optional(),
});
export type ShippingSelection = z.infer<typeof ShippingSelectionSchema>;
export const DeliveryAssignmentSchema = z.object({
  driverId: z.string().min(1),
  driverName: z.string().min(1),
  assignedAt: z.string().datetime(),
  pickedUpAt: z.string().datetime().optional(),
});
export type DeliveryAssignment = z.infer<typeof DeliveryAssignmentSchema>;
export const AssignDeliveryInputSchema = z.object({ driverId: z.string().trim().min(1) });
export const DeliveryActionInputSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('PICK_UP') }),
  z.object({ action: z.literal('DELIVERED'), receivedBy: z.string().trim().min(2).max(100),
    codCollectedVnd: z.number().int().nonnegative().optional() }),
  z.object({ action: z.literal('DELIVERY_FAILED'), reason: z.string().trim().min(3).max(300) }),
]);
export type DeliveryActionInput = z.infer<typeof DeliveryActionInputSchema>;
export const CodStatusSchema = z.enum(['NOT_APPLICABLE', 'PENDING_COLLECTION', 'COLLECTED_BY_CARRIER', 'REMITTED_TO_SHOP', 'FAILED']);
export type CodStatus = z.infer<typeof CodStatusSchema>;
export const ShippingQuoteSchema = z.object({
  carrierCode: CarrierCodeSchema,
  carrierName: z.string(),
  serviceName: z.string(),
  feeVnd: z.number().int().nonnegative(),
  estimatedDeliveryDate: z.string().date(),
  leadTimeDays: z.number().int().nonnegative(),
});
export type ShippingQuote = z.infer<typeof ShippingQuoteSchema>;
export const GhnAddressSchema = z.object({
  provinceName: z.string().trim().min(2),
  districtName: z.string().trim().min(2).optional(),
  wardName: z.string().trim().min(2),
  street: z.string().trim().min(3),
  districtId: z.number().int().positive().optional(),
  wardCode: z.string().trim().min(1).optional(),
  wardIdV2: z.number().int().positive().optional(),
});
export type GhnAddress = z.infer<typeof GhnAddressSchema>;
export const GhnQuoteInputSchema = z.object({
  address: GhnAddressSchema,
  subtotalVnd: z.number().int().nonnegative().optional(),
  weightGrams: z.number().int().min(1).max(50000),
  lengthCm: z.number().int().min(1).max(200),
  widthCm: z.number().int().min(1).max(200),
  heightCm: z.number().int().min(1).max(200),
  insuranceValueVnd: z.number().int().nonnegative().max(5000000).default(0),
});
export type GhnQuoteInput = z.infer<typeof GhnQuoteInputSchema>;
export const CreateShipmentInputSchema = z.object({
  weightGrams: z.number().int().min(1).max(50000),
  lengthCm: z.number().int().min(1).max(200),
  widthCm: z.number().int().min(1).max(200),
  heightCm: z.number().int().min(1).max(200),
  requiredNote: z.enum(['KHONGCHOXEMHANG', 'CHOXEMHANGKHONGTHU', 'CHOTHUHANG']).default('CHOXEMHANGKHONGTHU'),
  manualTrackingNumber: z.string().trim().min(3).max(80).optional(),
});
export type CreateShipmentInput = z.infer<typeof CreateShipmentInputSchema>;
export const GhnWebhookSchema = z.object({
  ShopID: z.number().int(), OrderCode: z.string().min(1), ClientOrderCode: z.string(),
  Type: z.string().min(1), Time: z.string().datetime(), Status: z.string().min(1),
  Description: z.string().optional(), Reason: z.string().optional(), CODAmount: z.number().int().nonnegative().optional(),
});
export type GhnWebhook = z.infer<typeof GhnWebhookSchema>;
export const ShippingQuoteResponseSchema = z.object({ quotes: z.array(ShippingQuoteSchema).min(1) });
export const PaymentStatusSchema = z.enum(['PENDING', 'PAID', 'FAILED', 'EXPIRED']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const PaymentEventSchema = z.object({
  source: z.enum(['IPN', 'QUERYDR', 'EXPIRY']),
  receivedAt: z.string().datetime(),
  responseCode: z.string().max(10).optional(),
  transactionStatus: z.string().max(10).optional(),
  transactionNo: z.string().max(30).optional(),
  bankCode: z.string().max(30).optional(),
  payDate: z.string().max(20).optional(),
  amount: z.number().int().nonnegative().optional(),
  result: z.enum(['APPLIED', 'DUPLICATE', 'INVALID_AMOUNT', 'LATE_PAID', 'NOT_FOUND', 'PENDING', 'ERROR']),
});
export type PaymentEvent = z.infer<typeof PaymentEventSchema>;

export const PaymentReconciliationResultSchema = z.object({
  orderCode: z.string(),
  status: z.enum(['PAID', 'FAILED', 'PENDING', 'EXPIRED']),
  source: z.enum(['QUERYDR', 'EXPIRY']),
});
export type PaymentReconciliationResult = z.infer<typeof PaymentReconciliationResultSchema>;

export const OrderStatusHistoryEntrySchema = z.object({
  status: OrderStatusSchema,
  fromStatus: OrderStatusSchema.optional(),
  timestamp: z.string(),
  actor: z.string().min(1),
  note: z.string().optional(),
});
export type OrderStatusHistoryEntry = z.infer<typeof OrderStatusHistoryEntrySchema>;

export const CraftingAssignmentSchema = z.object({
  artisanId: z.string().min(1),
  artisanName: z.string().min(1),
  estimatedCompletionDate: z.union([z.string().date(), z.string().datetime()]).optional(),
  progressPhotoUrl: z.string().url().refine((url) => /^https?:\/\//i.test(url)).optional(),
});
export type CraftingAssignment = z.infer<typeof CraftingAssignmentSchema>;
export const CraftingProgressSchema = CraftingAssignmentSchema.pick({
  estimatedCompletionDate: true, progressPhotoUrl: true,
}).extend({ note: z.string().trim().max(300).optional() })
  .refine((progress) => Object.values(progress).some(Boolean));
export type CraftingProgress = z.infer<typeof CraftingProgressSchema>;

export const ShippingAddressSchema = z.object({
  recipientName: z.string().trim().min(2, 'Tên người nhận không hợp lệ').max(100),
  phone: PhoneSchema,
  street: z.string().trim().min(3, 'Địa chỉ chi tiết không hợp lệ').max(200),
  district: z.string().trim().min(2, 'Quận/Huyện không hợp lệ').max(100).optional(),
  city: z.string().trim().min(2, 'Tỉnh/Thành phố không hợp lệ').max(100),
  ward: z.string().trim().min(2, 'Phường/Xã không hợp lệ').max(100).optional(),
  note: z.string().trim().max(300).optional(),
});
export type ShippingAddress = z.infer<typeof ShippingAddressSchema>;
export const SavedAddressInputSchema = ShippingAddressSchema.extend({
  ward: z.string().trim().min(2, 'Phường/Xã không hợp lệ').max(100),
  label: z.string().trim().min(1).max(60),
});
export const SavedAddressSchema = SavedAddressInputSchema.extend({ id: z.string().uuid() });
export type SavedAddress = z.infer<typeof SavedAddressSchema>;

export const CheckoutOrderItemInputSchema = z.object({
  productSlug: z.string().trim().min(1),
  variantSku: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/).optional(),
  quantity: z.number().int().min(1).max(99),
  customOptions: CustomOptionsSchema.optional(),
});
export type CheckoutOrderItemInput = z.infer<typeof CheckoutOrderItemInputSchema>;

export const ShippingQuoteInputSchema = z.object({
  city: z.string().trim().min(2).max(100),
  district: z.string().trim().min(2).max(100).optional(),
  ward: z.string().trim().min(2).max(100).optional(),
  items: z.array(CheckoutOrderItemInputSchema).min(1),
  subtotalVnd: z.number().int().nonnegative(),
  carrierCode: CarrierCodeSchema.optional(),
}).refine(({ district, ward }) => Boolean(district || ward), 'Cần quận/huyện cũ hoặc phường/xã mới để báo phí');

export const CreateOrderInputSchema = z.object({
  userId: z.string().trim().min(1).optional(),
  guestSessionId: z.string().trim().min(1).optional(),
  customerEmail: z.string().trim().email('Email khách hàng không hợp lệ').optional(),
  shippingAddress: ShippingAddressSchema.extend({ ward: z.string().trim().min(2, 'Phường/Xã không hợp lệ').max(100) }),
  paymentMethod: PaymentMethodSchema.default('COD'),
  carrierCode: CarrierCodeSchema.default('STANDARD'),
  voucherCode: VoucherCodeSchema.optional(),
  acceptMixedDyeLots: z.boolean().default(false),
  items: z.array(CheckoutOrderItemInputSchema).min(1, 'Đơn hàng phải có ít nhất 1 sản phẩm'),
});
export type CreateOrderInput = z.infer<typeof CreateOrderInputSchema>;

export const OrderPreviewInputSchema = CreateOrderInputSchema.omit({ userId: true, guestSessionId: true, customerEmail: true });
export const OrderPreviewSchema = z.object({
  items: z.array(CartItemSnapshotSchema).min(1), subtotalVnd: z.number().int().nonnegative(),
  discountVnd: z.number().int().nonnegative(), shippingFeeVnd: z.number().int().nonnegative(),
  totalVnd: z.number().int().nonnegative(), voucherCode: VoucherCodeSchema.optional(),
  shipping: ShippingQuoteSchema,
});
export type OrderPreview = z.infer<typeof OrderPreviewSchema>;

export const ReturnRequestKindSchema = z.enum(['CANCEL_REQUEST', 'RETURN_EXCHANGE', 'REFUND_ONLY']);
export const ReturnRequestStatusSchema = z.enum(['PENDING', 'PENDING_REFUND', 'APPROVED', 'REJECTED', 'ITEM_RECEIVED', 'REFUNDED', 'CANCELLED']);
export const ReturnReasonSchema = z.enum(['SHOP_ERROR', 'DAMAGED_IN_TRANSIT', 'WRONG_ITEM', 'OTHER']);
export const CreateReturnRequestSchema = z.object({
  orderCode: z.string().trim().min(8), kind: ReturnRequestKindSchema,
  reason: ReturnReasonSchema, detail: z.string().trim().min(10).max(1000),
  items: z.array(z.object({ productSlug: z.string().min(1), variantSku: z.string().min(1).optional(),
    orderLineIndex: z.number().int().nonnegative().optional(), quantity: z.number().int().positive() })).min(1).optional(),
  photoUrls: z.array(z.string().url()).max(5).default([]),
});
export const ReviewReturnRequestSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'ITEM_RECEIVED', 'REFUNDED']),
  rejectionReason: z.string().trim().min(10).max(500).optional(),
  restock: z.boolean().optional(),
  refundReference: z.string().trim().min(5).max(100).optional(),
  refundAmountVnd: z.number().int().positive().optional(),
  refundEvidenceUrl: z.string().url().refine((url) => /^https:\/\//i.test(url)).optional(),
});
export const ReturnAuditEntrySchema = z.object({
  at: z.string().datetime(), actorId: z.string(), actorRole: z.enum(['customer', 'admin', 'owner', 'order_staff', 'system']),
  from: ReturnRequestStatusSchema.optional(), to: ReturnRequestStatusSchema,
  note: z.string().optional(),
});
export const ReturnRequestSchema = z.object({
  id: z.string(), orderCode: z.string(), userId: z.string(), kind: ReturnRequestKindSchema,
  status: ReturnRequestStatusSchema, reason: ReturnReasonSchema, detail: z.string(),
  items: z.array(z.object({ productSlug: z.string(), variantSku: z.string().optional(),
    orderLineIndex: z.number().int().nonnegative().optional(), quantity: z.number().int().positive() })),
  photoUrls: z.array(z.string().url()), rejectionReason: z.string().optional(),
  refundReference: z.string().optional(), refundAmountVnd: z.number().int().nonnegative().optional(),
  refundEvidenceUrl: z.string().url().optional(),
  auditTrail: z.array(ReturnAuditEntrySchema), createdAt: z.string().datetime(),
});
export type ReturnRequest = z.infer<typeof ReturnRequestSchema>;

export const OrderDetailSchema = z.object({
  id: z.string().min(1),
  orderCode: z.string().min(1),
  idempotencyKey: IdempotencyKeySchema.optional(),
  requestFingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  userId: z.string().optional(),
  customerEmail: z.string().optional(),
  status: OrderStatusSchema,
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema.optional(),
  paymentExpiresAt: z.string().datetime().optional(),
  paymentBankCode: z.string().optional(),
  paymentPayDate: z.string().optional(),
  paymentResponseCode: z.string().optional(),
  paymentTransactionNo: z.string().optional(),
  paymentException: z.enum(['LATE_PAID_REFUND_PENDING', 'AMOUNT_MISMATCH']).optional(),
  paymentEvents: z.array(PaymentEventSchema).optional(),
  paymentUrl: z.string().url().optional(),
  shipping: ShippingSelectionSchema.optional(),
  deliveryAssignedTo: DeliveryAssignmentSchema.optional(),
  codStatus: CodStatusSchema.optional(),
  codCollectedAt: z.string().datetime().optional(),
  codRemittedAt: z.string().datetime().optional(),
  codAmountVnd: z.number().int().nonnegative().optional(),
  codCollectedVnd: z.number().int().nonnegative().optional(),
  codFeeVnd: z.number().int().nonnegative().optional(),
  codRemittedVnd: z.number().int().nonnegative().optional(),
  codDifferenceVnd: z.number().int().optional(),
  codReconciliationReference: z.string().optional(),
  refundedVnd: z.number().int().nonnegative().optional(),
  shippingAddress: ShippingAddressSchema,
  items: z.array(CartItemSnapshotSchema),
  subtotalVnd: z.number().int().nonnegative(),
  discountVnd: z.number().int().nonnegative().optional(),
  voucherCode: z.string().optional(),
  shippingFeeVnd: z.number().int().nonnegative(),
  totalVnd: z.number().int().nonnegative(),
  inventoryRestored: z.boolean().default(false),
  statusHistory: z.array(OrderStatusHistoryEntrySchema).optional(),
  trackingNumber: z.string().optional(),
  craftingAssignedTo: CraftingAssignmentSchema.optional(),
  createdAt: z.string(),
});
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

export const UpdateOrderStatusInputSchema = z.object({
  status: OrderStatusSchema,
  actor: z.string().trim().min(1).optional(),
  note: z.string().trim().max(300).optional(),
  craftingAssignedTo: CraftingAssignmentSchema.optional(),
  trackingNumber: z.string().trim().min(3).max(80).optional(),
  estimatedDeliveryDate: z.string().date().optional(),
  carrierCode: CarrierCodeSchema.optional(),
  deliveryFailureReason: z.string().trim().min(3).max(300).optional(),
  redeliveryScheduledFor: z.string().datetime().optional(),
  redeliveryCustomerConfirmed: z.boolean().optional(),
  redeliveryFeeVnd: z.number().int().nonnegative().optional(),
  restockReturnedItems: z.boolean().optional(),
  returnReceivedConfirmed: z.boolean().optional(),
  returnReceiptNote: z.string().trim().min(10).max(300).optional(),
});
export const UpdateCodStatusInputSchema = z.object({
  status: z.enum(['COLLECTED_BY_CARRIER', 'REMITTED_TO_SHOP', 'FAILED']),
  note: z.string().trim().max(300).optional(),
  collectedVnd: z.number().int().nonnegative().optional(),
  feeVnd: z.number().int().nonnegative().optional(),
  remittedVnd: z.number().int().nonnegative().optional(),
  reconciliationReference: z.string().trim().min(5).max(100).optional(),
});

export const EmailTemplateKindSchema = z.enum(['verify-email', 'reset-password', 'order-confirmation',
  'payment-update', 'shipping-update', 'support-confirmation']);
export type EmailTemplateKind = z.infer<typeof EmailTemplateKindSchema>;
export const EmailLogStatusSchema = z.enum(['PENDING', 'SENT', 'FAILED']);
export const EmailLogSchema = z.object({
  id: z.string(), kind: EmailTemplateKindSchema, to: z.string().email(),
  status: EmailLogStatusSchema, attempts: z.number().int().nonnegative(),
  nextAttemptAt: z.string().datetime().optional(), sentAt: z.string().datetime().optional(),
  lastError: z.string().optional(), createdAt: z.string().datetime(),
});
export type UpdateOrderStatusInput = z.infer<typeof UpdateOrderStatusInputSchema>;

// --- Stage 8: Reviews & Cassandra Activity Log Contracts ---

export const MAX_REVIEW_PHOTO_BYTES = 256 * 1024;
const ReviewPhotoUrlSchema = z
  .string()
  .trim()
  .max(Math.ceil(MAX_REVIEW_PHOTO_BYTES / 3) * 4 + 32)
  .refine(
    (url) => /^https?:\/\/[^\s]+\.(jpe?g|png|webp)(\?[^\s]*)?$/i.test(url) ||
      /^data:image\/(?:jpeg;base64,\/9j\/|png;base64,iVBORw0KGgo|webp;base64,UklGR)[a-zA-Z0-9+/]*={0,2}$/.test(url),
    'Ảnh đánh giá chỉ hỗ trợ định dạng jpg, jpeg, png hoặc webp',
  );

export const CreateReviewInputSchema = z.object({
  productSlug: z.string().trim().min(1),
  orderCode: z.string().trim().min(1),
  authorName: z.string().trim().min(2),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(5, 'Nội dung đánh giá cần ít nhất 5 ký tự'),
  title: z.string().trim().min(2).max(120).optional(),
  variantLabel: z.string().trim().optional(),
  photos: z.array(ReviewPhotoUrlSchema).max(3, 'Tối đa 3 ảnh đánh giá').optional(),
});
export type CreateReviewInput = z.infer<typeof CreateReviewInputSchema>;

export const ReviewSummarySchema = z.object({
  id: z.string().min(1),
  productSlug: z.string().min(1),
  productName: z.string().min(1),
  orderCode: z.string().min(1),
  authorName: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(1),
  title: z.string().optional(),
  variantLabel: z.string().optional(),
  photos: z.array(z.string()).optional(),
  verifiedPurchase: z.boolean().default(true),
  reply: z.string().optional(),
  createdAt: z.string(),
});
export type ReviewSummary = z.infer<typeof ReviewSummarySchema>;

// --- Aggregation Pipeline Analytics Contracts (Spec Chapter 4) ---

export const MonthlyRevenueStatSchema = z.object({
  month: z.string().min(1),
  totalRevenueVnd: z.number().int().nonnegative(),
  totalOrders: z.number().int().nonnegative(),
  totalItemsSold: z.number().int().nonnegative(),
  totalDiscountVnd: z.number().int().nonnegative().optional(),
  averageOrderValueVnd: z.number().int().nonnegative(),
});
export type MonthlyRevenueStat = z.infer<typeof MonthlyRevenueStatSchema>;

export const TopYarnStatSchema = z.object({
  sku: z.string().min(1),
  productName: z.string().min(1),
  totalQuantitySold: z.number().int().nonnegative(),
  totalSalesValueVnd: z.number().int().nonnegative(),
});
export type TopYarnStat = z.infer<typeof TopYarnStatSchema>;

export const CustomOrderRatioStatSchema = z.object({
  orderType: z.string().min(1),
  orderCount: z.number().int().nonnegative(),
  totalRevenueVnd: z.number().int().nonnegative(),
  percentageOfOrders: z.number().min(0).max(100),
});
export type CustomOrderRatioStat = z.infer<typeof CustomOrderRatioStatSchema>;

export const OrderAnalyticsResponseSchema = z.object({
  monthlyRevenue: z.array(MonthlyRevenueStatSchema),
  topYarns: z.array(TopYarnStatSchema),
  customOrderRatio: z.array(CustomOrderRatioStatSchema),
});
export type OrderAnalyticsResponse = z.infer<typeof OrderAnalyticsResponseSchema>;

export const ActivityActionTypeSchema = z.enum([
  'VIEW_PRODUCT',
  'SEARCH_CATALOG',
  'ADD_TO_CART',
  'PLACE_ORDER',
]);
export type ActivityActionType = z.infer<typeof ActivityActionTypeSchema>;

export const RecordActivityInputSchema = z.object({
  actorId: z.string().trim().min(1),
  actionType: ActivityActionTypeSchema,
  productSlug: z.string().trim().optional(),
  searchQuery: z.string().trim().optional(),
  metadata: z.record(z.string(), z.string()).default({}),
});
export type RecordActivityInput = z.infer<typeof RecordActivityInputSchema>;

export const ActivityEventSchema = z.object({
  actorId: z.string().min(1),
  dayBucket: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  occurredAt: z.string().min(1),
  eventId: z.string().min(1),
  actionType: ActivityActionTypeSchema,
  productSlug: z.string().optional(),
  searchQuery: z.string().optional(),
  metadata: z.record(z.string(), z.string()).default({}),
  storageEngine: z.enum(['cassandra', 'memory-fallback']),
});
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;

// --- Stage 9: Neo4j Recommendation Contracts ---

export const RecommendationItemSchema = z.object({
  productSlug: z.string().min(1),
  productName: z.string().min(1),
  categorySlug: z.string().min(1),
  categoryName: z.string().min(1),
  priceVnd: z.number().int().nonnegative(),
  visualTheme: VisualThemeSchema,
  reason: z.string().min(1),
  score: z.number().nonnegative(),
});
export type RecommendationItem = z.infer<typeof RecommendationItemSchema>;

export const RecommendationResponseSchema = z.object({
  targetSlug: z.string().min(1),
  sourceEngine: z.enum(['neo4j', 'mongodb-fallback']),
  items: z.array(RecommendationItemSchema),
});
export type RecommendationResponse = z.infer<typeof RecommendationResponseSchema>;
