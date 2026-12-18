import { z } from 'zod';

const StudioSizesSchema = z.object({
  S: z.number().int().min(1).max(100),
  M: z.number().int().min(1).max(100),
  L: z.number().int().min(1).max(100),
});

const StudioHoursSchema = z.object({
  S: z.string().trim().min(1).max(80),
  M: z.string().trim().min(1).max(80),
  L: z.string().trim().min(1).max(80),
});

const StudioProjectFieldsSchema = z.object({
  id: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  name: z.string().trim().min(1).max(120),
  tagline: z.string().trim().min(1).max(240),
  baseSkeins: StudioSizesSchema,
  yarnWeightGrams: z.number().int().min(25).max(500),
  maxColors: z.number().int().min(1).max(8),
  recommendedHookMm: z.string().trim().min(1).max(100),
  recommendedToolSlug: z.string().trim().max(120).optional(),
  estimatedHours: StudioHoursSchema,
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(999),
});
export const StudioProjectSchema = StudioProjectFieldsSchema.extend({
  yarnWeightGrams: StudioProjectFieldsSchema.shape.yarnWeightGrams.default(125),
  maxColors: StudioProjectFieldsSchema.shape.maxColors.default(4),
  active: StudioProjectFieldsSchema.shape.active.default(true),
  sortOrder: StudioProjectFieldsSchema.shape.sortOrder.default(0),
});
export type StudioProject = z.infer<typeof StudioProjectSchema>;

export const UpdateStudioProjectSchema = StudioProjectFieldsSchema.omit({ id: true }).partial()
  .refine((patch) => Object.keys(patch).length > 0, 'Cần ít nhất một trường để cập nhật');
