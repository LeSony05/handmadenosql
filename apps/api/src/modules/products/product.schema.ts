import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type {
  CareInstruction,
  ProductSpecification,
  ProductStatus,
  ProductType,
  ProductVariant,
  RecentReviewSubset,
  VisualTheme,
} from '@handmade/shared-types';

export type ProductDocument = HydratedDocument<Product>;

@Schema({ timestamps: true, collection: 'san_pham' })
export class Product {
  @Prop({ type: String, required: true, unique: true, trim: true })
  code!: string;

  @Prop({ type: String, required: true, unique: true, trim: true, index: true })
  slug!: string;

  @Prop({ type: String, required: true, trim: true })
  name!: string;

  @Prop({ type: String, required: false, index: true })
  productType?: ProductType;

  @Prop({ type: String, required: true, trim: true, index: true })
  categorySlug!: string;

  @Prop({ type: String, required: true, trim: true })
  categoryName!: string;

  @Prop({ type: Number, required: true, min: 0, index: true })
  priceVnd!: number;

  @Prop({ type: Number, required: false, min: 0 })
  compareAtPriceVnd?: number;

  @Prop({ type: Number, required: true, min: 0 })
  stock!: number;

  @Prop({ type: Number, min: 0 })
  averageCostVnd?: number;

  @Prop({ type: Number, required: true, min: 0, default: 5 })
  lowStockThreshold!: number;

  @Prop({ type: String, required: true, default: 'active', index: true })
  status!: ProductStatus;

  @Prop({ type: String, required: false })
  tag?: string;

  @Prop({ type: String, required: false })
  imageUrl?: string;

  @Prop({ type: [String], default: [] })
  imageUrls!: string[];

  @Prop({ type: String, required: true, default: 'coral' })
  visualTheme!: VisualTheme;

  @Prop({ type: Number, required: true, default: 4.9 })
  ratingAverage!: number;

  @Prop({ type: Number, required: true, default: 0, index: true })
  ratingCount!: number;

  @Prop({ type: Boolean, required: true, default: false, index: true })
  featured!: boolean;

  @Prop({ type: String, required: false, default: '' })
  shortDescription!: string;

  @Prop({ type: String, required: false, default: '' })
  descriptionTitle!: string;

  @Prop({ type: [String], default: [] })
  descriptionParagraphs!: string[];

  @Prop({ type: [String], default: [] })
  recommendedUses!: string[];

  @Prop({ type: [Object], default: [] })
  careInstructions!: CareInstruction[];

  @Prop({ type: [String], default: [] })
  benefits!: string[];

  @Prop({ type: [Object], default: [] })
  specifications!: ProductSpecification[];

  @Prop({ type: Object, required: false, default: {} })
  attributes?: Record<string, unknown>;

  @Prop({ type: Object })
  kitResources?: import('@handmade/shared-types').KitResources;

  @Prop({ type: Object })
  ratingBreakdown?: Record<string, number>;

  @Prop({ type: [Object], default: [] })
  variants!: ProductVariant[];

  @Prop({ type: [Object], default: [] })
  recentReviews!: RecentReviewSubset[];

  createdAt?: Date;
  updatedAt?: Date;
}

export const ProductSchema = SchemaFactory.createForClass(Product);

ProductSchema.index(
  {
    name: 'text',
    tag: 'text',
    'attributes.fiber_composition': 'text',
    shortDescription: 'text',
    code: 'text',
  },
  {
    weights: {
      name: 10,
      tag: 5,
      'attributes.fiber_composition': 3,
      shortDescription: 1,
      code: 4,
    },
    name: 'idx_products_text_search',
  },
);
ProductSchema.index({ categorySlug: 1, status: 1, priceVnd: 1, ratingAverage: -1 });
ProductSchema.index({ status: 1, createdAt: -1 });
ProductSchema.index({ status: 1, ratingCount: -1 });
ProductSchema.index({ 'variants.sku': 1 }, { sparse: true });
ProductSchema.index({ 'variants.dyeLot': 1 }, { sparse: true });
