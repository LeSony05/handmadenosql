import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type {
  CategoryAccentToken,
  CategoryAncestor,
  CategoryAttributeTemplate,
} from '@handmade/shared-types';

export type CategoryDocument = HydratedDocument<Category>;

@Schema({ timestamps: true, collection: 'danh_muc' })
export class Category {
  @Prop({ type: String, required: true, unique: true, trim: true, index: true })
  slug!: string;

  @Prop({ type: String, required: true, trim: true })
  name!: string;

  @Prop({ type: String, required: true, trim: true })
  description!: string;

  @Prop({ type: String, required: true, default: 'rose' })
  accentToken!: CategoryAccentToken;

  @Prop({ type: Number, required: true, default: 0 })
  productCount!: number;

  @Prop({ type: String, required: false, default: null, index: true })
  parentId?: string | null;

  @Prop({ type: [Object], default: [] })
  ancestors!: CategoryAncestor[];

  @Prop({ type: [Object], default: [] })
  attributeTemplate!: CategoryAttributeTemplate[];
}

export const CategorySchema = SchemaFactory.createForClass(Category);
CategorySchema.index({ 'ancestors.id': 1 });
