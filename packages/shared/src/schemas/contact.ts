import { z } from 'zod';

export const CreateContactEnquiryRequestSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(200),
  subject: z.string().trim().max(200).optional(),
  message: z.string().trim().min(2, 'Message is required').max(4000),
  marketingConsent: z.boolean().optional(),
});
export type CreateContactEnquiryRequest = z.infer<typeof CreateContactEnquiryRequestSchema>;

export const CreateContactEnquiryResponseSchema = z.object({
  id: z.string(),
  receivedAt: z.string(),
});
export type CreateContactEnquiryResponse = z.infer<typeof CreateContactEnquiryResponseSchema>;
