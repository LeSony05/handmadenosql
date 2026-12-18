import { z } from 'zod';

export const ProductSortSchema = z.enum(['newest', 'price-asc', 'price-desc', 'popular']);
export type ProductSort = z.infer<typeof ProductSortSchema>;

export const ProductStatusSchema = z.enum(['active', 'draft', 'archived', 'discontinued']);
export type ProductStatus = z.infer<typeof ProductStatusSchema>;

export const ProductTypeSchema = z.enum(['yarn', 'tool', 'handmade', 'kit']);
export type ProductType = z.infer<typeof ProductTypeSchema>;

export const CategoryAncestorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
});
export type CategoryAncestor = z.infer<typeof CategoryAncestorSchema>;

export const CategoryAttributeTemplateSchema = z.object({
  key: z.string().trim().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/).refine((key) => key !== 'dyeLot'),
  label: z.string().trim().min(1).max(100),
  type: z.enum(['string', 'number', 'boolean', 'select']).default('string'),
  required: z.boolean().default(false),
  options: z.array(z.string().trim().min(1).max(150)).max(30).optional(),
}).refine((field) => field.type !== 'select' || Boolean(field.options?.length), {
  path: ['options'],
  message: 'Thuộc tính kiểu danh sách phải có ít nhất một lựa chọn',
});
export type CategoryAttributeTemplate = z.infer<typeof CategoryAttributeTemplateSchema>;

export const RecentReviewSubsetSchema = z.object({
  reviewId: z.string().min(1),
  authorName: z.string().min(1),
  rating: z.number().int().min(1).max(5),
  comment: z.string().min(1),
  createdAt: z.string(),
});
export type RecentReviewSubset = z.infer<typeof RecentReviewSubsetSchema>;

export const VisualThemeSchema = z.enum([
  'coral',
  'mint',
  'yellow',
  'purple',
  'cream',
  'blue',
]);
export type VisualTheme = z.infer<typeof VisualThemeSchema>;

export const CategoryAccentTokenSchema = z.enum(['rose', 'mint', 'butter', 'lavender']);
export type CategoryAccentToken = z.infer<typeof CategoryAccentTokenSchema>;

export const CategorySummarySchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().min(1),
  accentToken: CategoryAccentTokenSchema,
  productCount: z.number().int().nonnegative().default(0),
  parentId: z.string().nullable().optional(),
  ancestors: z.array(CategoryAncestorSchema).optional(),
  attributeTemplate: z.array(CategoryAttributeTemplateSchema).optional(),
});
export type CategorySummary = z.infer<typeof CategorySummarySchema>;

export const CategoryTemplateSchema = z.array(CategoryAttributeTemplateSchema).max(12)
  .refine((fields) => new Set(fields.map(({ key }) => key)).size === fields.length, {
    message: 'Mã thuộc tính không được trùng',
  });

export const CreateCategoryInputSchema = z.object({
  slug: z.string().trim().max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  accentToken: CategoryAccentTokenSchema.default('rose'),
  parentId: z.string().regex(/^[a-fA-F0-9]{24}$/).nullable().default(null),
  attributeTemplate: CategoryTemplateSchema.default([]),
});
export type CreateCategoryInput = z.infer<typeof CreateCategoryInputSchema>;

export const ProductVariantSchema = z.object({
  sku: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'SKU không hợp lệ'),
  color: z.string().min(1),
  colorHex: z.string().optional(),
  material: z.string().optional(),
  weightOrSize: z.string().min(1),
  dyeLot: z.string().trim().min(1).optional(),
  leadTimeOverrideDays: z.number().int().nonnegative().optional(),
  priceVnd: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative(),
  lowStockThreshold: z.number().int().nonnegative().optional(),
});
export type ProductVariant = z.infer<typeof ProductVariantSchema>;

const KitResourceUrlSchema = z.string().trim().url().refine((url) => /^https?:\/\//i.test(url));
export const KitResourcesSchema = z.object({
  chartPdfUrl: KitResourceUrlSchema.optional(),
  videoUrl: KitResourceUrlSchema.optional(),
});
export type KitResources = z.infer<typeof KitResourcesSchema>;

export const CareInstructionSchema = z.object({
  step: z.string().min(1),
  title: z.string().min(1),
  detail: z.string().min(1),
});
export type CareInstruction = z.infer<typeof CareInstructionSchema>;

export const ProductSpecificationSchema = z.object({
  label: z.string().min(1),
  value: z.string().min(1),
});
export type ProductSpecification = z.infer<typeof ProductSpecificationSchema>;

export const ProductSummarySchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  slug: z.string().min(1),
  name: z.string().min(1),
  productType: ProductTypeSchema.optional(),
  categorySlug: z.string().min(1),
  categoryName: z.string().min(1),
  priceVnd: z.number().int().nonnegative(),
  compareAtPriceVnd: z.number().int().nonnegative().optional(),
  stock: z.number().int().nonnegative(),
  lowStockThreshold: z.number().int().nonnegative().optional(),
  status: ProductStatusSchema.default('active'),
  tag: z.string().optional(),
  imageUrl: z.string().trim().min(1).optional(),
  imageUrls: z.array(z.string().trim().min(1)).max(12).optional(),
  visualTheme: VisualThemeSchema.default('coral'),
  ratingAverage: z.number().min(0).max(5).default(4.9),
  ratingCount: z.number().int().nonnegative().default(0),
  featured: z.boolean().default(false),
  variantOptions: z.array(ProductVariantSchema).optional(),
});
export type ProductSummary = z.infer<typeof ProductSummarySchema>;

export const ProductDetailSchema = ProductSummarySchema.extend({
  shortDescription: z.string().default(''),
  descriptionTitle: z.string().default(''),
  descriptionParagraphs: z.array(z.string()).default([]),
  recommendedUses: z.array(z.string()).default([]),
  careInstructions: z.array(CareInstructionSchema).default([]),
  benefits: z.array(z.string()).default([]),
  specifications: z.array(ProductSpecificationSchema).default([]),
  attributes: z.record(z.string(), z.unknown()).optional(),
  kitResources: KitResourcesSchema.optional(),
  variants: z.array(ProductVariantSchema).default([]),
  recentReviews: z.array(RecentReviewSubsetSchema).max(3).optional(),
  ratingBreakdown: z.record(z.string(), z.number().int().nonnegative()).optional(),
  updatedAt: z.string().datetime().optional(),
  relatedProducts: z.array(ProductSummarySchema).default([]),
});
export type ProductDetail = z.infer<typeof ProductDetailSchema>;

export const ProductListQuerySchema = z.object({
  category: z.string().trim().min(1).optional(),
  productType: ProductTypeSchema.optional(),
  dyeLot: z.string().trim().min(1).optional(),
  attribute: z.array(z.string().max(240).regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}:.+$/s))
    .max(12).optional(),
  facets: z.literal('true').optional(),
  minPriceVnd: z.coerce.number().int().nonnegative().optional(),
  maxPriceVnd: z.coerce.number().int().nonnegative().optional(),
  search: z.string().trim().min(1).optional(),
  sort: ProductSortSchema.default('popular'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
  featured: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .transform((value) => (typeof value === 'boolean' ? value : value === 'true'))
    .optional(),
  status: ProductStatusSchema.optional(),
}).refine(({ minPriceVnd, maxPriceVnd }) => (
  minPriceVnd === undefined || maxPriceVnd === undefined || minPriceVnd <= maxPriceVnd
), { path: ['maxPriceVnd'], message: 'Giá tối đa phải lớn hơn hoặc bằng giá tối thiểu' });

export const CatalogFacetSchema = z.object({
  key: z.string(),
  label: z.string(),
  options: z.array(z.object({
    value: z.string(),
    count: z.number().int().nonnegative(),
  })),
});
export type CatalogFacet = z.infer<typeof CatalogFacetSchema>;
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const PaginatedProductsSchema = z.object({
  items: z.array(ProductSummarySchema),
  total: z.number().int().nonnegative(),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  totalPages: z.number().int().nonnegative(),
  facets: z.array(CatalogFacetSchema).optional(),
});
export type PaginatedProducts = z.infer<typeof PaginatedProductsSchema>;

export const CreateProductInputSchema = z.object({
  code: z.string().trim().min(1, 'Mã sản phẩm không được để trống'),
  slug: z
    .string()
    .trim()
    .min(1, 'Slug không được để trống')
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug chỉ gồm chữ thường, số và dấu gạch ngang'),
  name: z.string().trim().min(1, 'Tên sản phẩm không được để trống'),
  productType: ProductTypeSchema.optional(),
  categorySlug: z.string().trim().min(1, 'Danh mục không được để trống'),
  categoryName: z.string().trim().min(1, 'Tên danh mục không được để trống'),
  priceVnd: z.number().int('Giá phải là số nguyên VND').nonnegative('Giá không được âm'),
  compareAtPriceVnd: z.number().int().nonnegative().optional(),
  stock: z.number().int('Tồn kho phải là số nguyên').nonnegative('Tồn kho không được âm'),
  lowStockThreshold: z.number().int().nonnegative().default(5),
  status: ProductStatusSchema.default('active'),
  tag: z.string().trim().optional(),
  imageUrl: z.string().trim().min(1).optional(),
  imageUrls: z.array(z.string().trim().min(1)).max(12).default([]),
  visualTheme: VisualThemeSchema.default('coral'),
  ratingAverage: z.number().min(0).max(5).default(4.9),
  ratingCount: z.number().int().nonnegative().default(0),
  featured: z.boolean().default(false),
  shortDescription: z.string().default(''),
  descriptionTitle: z.string().default(''),
  descriptionParagraphs: z.array(z.string()).default([]),
  recommendedUses: z.array(z.string()).default([]),
  careInstructions: z.array(CareInstructionSchema).default([]),
  benefits: z.array(z.string()).default([]),
  specifications: z.array(ProductSpecificationSchema).default([]),
  attributes: z.record(z.string(), z.unknown()).optional(),
  kitResources: KitResourcesSchema.optional(),
  variants: z.array(ProductVariantSchema).default([]).refine(
    (variants) => new Set(variants.map(({ sku }) => sku)).size === variants.length,
    { message: 'Mã SKU của các biến thể phải khác nhau' },
  ),
});
export type CreateProductInput = z.infer<typeof CreateProductInputSchema>;

export const UpdateProductInputSchema = CreateProductInputSchema.partial().extend({
  expectedUpdatedAt: z.string().datetime().optional(),
  changeReason: z.string().trim().min(10).max(500).optional(),
}).refine(
  ({ expectedUpdatedAt: _expected, ...fields }) => Object.keys(fields).length > 0,
  { message: 'Cần ít nhất một trường để cập nhật' },
);
export type UpdateProductInput = z.infer<typeof UpdateProductInputSchema>;

export const CategoryStatsSchema = z.object({
  categorySlug: z.string().min(1),
  categoryName: z.string().min(1),
  productCount: z.number().int().nonnegative(),
  totalStock: z.number().int().nonnegative(),
  minPriceVnd: z.number().int().nonnegative(),
  maxPriceVnd: z.number().int().nonnegative(),
  avgPriceVnd: z.number().int().nonnegative(),
  inventoryValueVnd: z.number().int().nonnegative(),
});
export type CategoryStats = z.infer<typeof CategoryStatsSchema>;

export const CatalogStatsSchema = z.object({
  totalProducts: z.number().int().nonnegative(),
  totalStock: z.number().int().nonnegative(),
  averagePriceVnd: z.number().int().nonnegative(),
  totalInventoryValueVnd: z.number().int().nonnegative(),
  byCategory: z.array(CategoryStatsSchema),
});
export type CatalogStats = z.infer<typeof CatalogStatsSchema>;

export function formatVnd(amountVnd: number): string {
  if (!Number.isInteger(amountVnd) || amountVnd < 0) {
    throw new Error(`Invalid integer VND amount: ${amountVnd}`);
  }
  const formatted = amountVnd.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formatted}đ`;
}
