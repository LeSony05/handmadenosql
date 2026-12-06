import { z } from 'zod';
import { ProductTypeSchema, VisualThemeSchema } from './catalog.js';

// --- Stage 6: Auth & Redis Cart Contracts ---

export const UserRoleSchema = z.enum(['customer', 'artisan', 'admin']);
export type UserRole = z.infer<typeof UserRoleSchema>;

const PhoneSchema = z.string().trim().regex(/^\+?[0-9]{9,15}$/, 'Số điện thoại không hợp lệ');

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
  email: z.string().trim().max(254).email('Email không hợp lệ').toLowerCase(),
  password: z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự').max(128, 'Mật khẩu tối đa 128 ký tự'),
  phone: PhoneSchema.optional(),
});
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

export const LoginInputSchema = z.object({
  email: z.string().trim().max(254).email('Email không hợp lệ').toLowerCase(),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu').max(128, 'Mật khẩu tối đa 128 ký tự'),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const UserProfileSchema = z.object({
  id: z.string().min(1),
  fullName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  role: UserRoleSchema,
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
  'COMPLETED',
  'CANCELLED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const PaymentMethodSchema = z.enum(['COD', 'VNPAY_QR']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;
export const PaymentStatusSchema = z.enum(['PENDING', 'PAID', 'FAILED']);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const OrderStatusHistoryEntrySchema = z.object({
  status: OrderStatusSchema,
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
  recipientName: z.string().trim().min(2, 'Tên người nhận không hợp lệ'),
  phone: PhoneSchema,
  street: z.string().trim().min(3, 'Địa chỉ chi tiết không hợp lệ'),
  district: z.string().trim().min(2, 'Quận/Huyện không hợp lệ'),
  city: z.string().trim().min(2, 'Tỉnh/Thành phố không hợp lệ'),
  note: z.string().trim().optional(),
});
export type ShippingAddress = z.infer<typeof ShippingAddressSchema>;
export const SavedAddressInputSchema = ShippingAddressSchema.extend({
  label: z.string().trim().min(1).max(60),
});
export const SavedAddressSchema = SavedAddressInputSchema.extend({ id: z.string().uuid() });
export type SavedAddress = z.infer<typeof SavedAddressSchema>;

export const CheckoutOrderItemInputSchema = z.object({
  productSlug: z.string().trim().min(1),
  variantSku: z.string().trim().optional(),
  quantity: z.number().int().min(1).max(99),
  customOptions: CustomOptionsSchema.optional(),
});
export type CheckoutOrderItemInput = z.infer<typeof CheckoutOrderItemInputSchema>;

export const CreateOrderInputSchema = z.object({
  userId: z.string().trim().min(1).optional(),
  guestSessionId: z.string().trim().min(1).optional(),
  customerEmail: z.string().trim().email('Email khách hàng không hợp lệ').optional(),
  shippingAddress: ShippingAddressSchema,
  paymentMethod: PaymentMethodSchema.default('COD'),
  voucherCode: z.string().trim().regex(/^[A-Z0-9_-]{3,40}$/i, 'Mã giảm giá không hợp lệ').optional(),
  items: z.array(CheckoutOrderItemInputSchema).min(1, 'Đơn hàng phải có ít nhất 1 sản phẩm'),
});
export type CreateOrderInput = z.infer<typeof CreateOrderInputSchema>;

export const OrderDetailSchema = z.object({
  id: z.string().min(1),
  orderCode: z.string().min(1),
  userId: z.string().optional(),
  customerEmail: z.string().optional(),
  status: OrderStatusSchema,
  paymentMethod: PaymentMethodSchema,
  paymentStatus: PaymentStatusSchema.optional(),
  paymentUrl: z.string().url().optional(),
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
  metadata: z.record(z.string()).default({}),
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
  metadata: z.record(z.string()).default({}),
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
