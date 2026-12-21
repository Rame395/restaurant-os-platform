import { z } from 'zod';
import { OfferTypeSchema } from '../enums.js';

export const OfferPublicSchema = z.object({
  id: z.string(),
  slug: z.string(),
  type: OfferTypeSchema,
  title: z.string(),
  description: z.string(),
  meta: z.string().nullable(),
  promoCode: z.string().nullable(),
  eventDate: z.string().nullable(),
  eventTime: z.string().nullable(),
  bookingPrefill: z
    .object({
      party: z.number().int().optional(),
      notes: z.string().optional(),
    })
    .nullable(),
});
export type OfferPublic = z.infer<typeof OfferPublicSchema>;

export const OffersListResponseSchema = z.object({
  offers: z.array(OfferPublicSchema),
});
export type OffersListResponse = z.infer<typeof OffersListResponseSchema>;

export const ValidatePromoRequestSchema = z.object({
  code: z.string().trim().min(1).max(40),
  subtotalMinor: z.number().int().nonnegative().optional(),
});
export type ValidatePromoRequest = z.infer<typeof ValidatePromoRequestSchema>;

export const ValidatePromoResponseSchema = z.object({
  valid: z.boolean(),
  code: z.string(),
  percentOff: z.number().int().nonnegative(),
  amountOffMinor: z.number().int().nonnegative(),
  description: z.string().nullable(),
  reason: z.string().optional(),
});
export type ValidatePromoResponse = z.infer<typeof ValidatePromoResponseSchema>;
