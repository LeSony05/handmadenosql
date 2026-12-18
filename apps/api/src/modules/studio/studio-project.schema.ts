import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { HydratedDocument } from 'mongoose';
import type { StudioProject } from '@handmade/shared-types';

export type StudioProjectDocument = HydratedDocument<StudioProjectRecord>;

@Schema({ collection: 'studio_projects', timestamps: true })
export class StudioProjectRecord {
  @Prop({ type: String, required: true, unique: true, trim: true }) slug!: string;
  @Prop({ type: String, required: true, trim: true }) name!: string;
  @Prop({ type: String, required: true, trim: true }) tagline!: string;
  @Prop({ type: Object, required: true }) baseSkeins!: StudioProject['baseSkeins'];
  @Prop({ type: Number, required: true, default: 125 }) yarnWeightGrams!: number;
  @Prop({ type: Number, required: true, default: 4 }) maxColors!: number;
  @Prop({ type: String, required: true, trim: true }) recommendedHookMm!: string;
  @Prop({ type: String, trim: true }) recommendedToolSlug?: string;
  @Prop({ type: Object, required: true }) estimatedHours!: StudioProject['estimatedHours'];
  @Prop({ type: Boolean, default: true, index: true }) active!: boolean;
  @Prop({ type: Number, default: 0 }) sortOrder!: number;
}

export const StudioProjectRecordSchema = SchemaFactory.createForClass(StudioProjectRecord);
StudioProjectRecordSchema.index({ active: 1, sortOrder: 1, slug: 1 });
