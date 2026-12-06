import { z } from 'zod';

export const SupportTicketStatusSchema = z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
export const SupportTicketTypeSchema = z.enum(['CONTACT', 'COMPLAINT']);
export const CreateSupportTicketSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  type: SupportTicketTypeSchema,
  subject: z.string().trim().min(5).max(180),
  message: z.string().trim().min(10).max(5000),
  orderCode: z.string().trim().max(40).optional(),
});
export type CreateSupportTicket = z.infer<typeof CreateSupportTicketSchema>;
export const SupportTicketSchema = CreateSupportTicketSchema.extend({
  id: z.string(),
  status: SupportTicketStatusSchema,
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type SupportTicket = z.infer<typeof SupportTicketSchema>;

export const UploadPurposeSchema = z.enum(['product', 'variant', 'review', 'progress', 'return']);
export const UploadedImageSchema = z.object({
  url: z.string().url(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});
export type UploadedImage = z.infer<typeof UploadedImageSchema>;
