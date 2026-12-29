import { z } from 'zod';
import { OfferTypeSchema, OrderTypeSchema } from '../enums.js';

export const DisplayOrderCardSchema = z.object({
  id: z.string(),
  orderNumber: z.number().int(),
  type: OrderTypeSchema,
  tableNumber: z.number().int().nullable(),
  guestInitial: z.string().nullable(),
  status: z.enum(['PREPARING', 'READY']),
  stage: z.enum(['RECEIVED', 'PREPARING', 'READY']),
  itemsTotal: z.number().int().nonnegative(),
  itemsReady: z.number().int().nonnegative(),
  preparingAt: z.string().nullable(),
  readyAt: z.string().nullable(),
  receivedAt: z.string(),
});
export type DisplayOrderCard = z.infer<typeof DisplayOrderCardSchema>;

export const DisplayOfferCardSchema = z.object({
  id: z.string(),
  type: OfferTypeSchema,
  title: z.string(),
  description: z.string(),
  meta: z.string().nullable(),
  promoCode: z.string().nullable(),
});
export type DisplayOfferCard = z.infer<typeof DisplayOfferCardSchema>;

export const DisplayBoardResponseSchema = z.object({
  restaurant: z.object({
    name: z.string(),
    tagline: z.string(),
    timezone: z.string(),
  }),
  displayFadeMinutes: z.number().int(),
  serverTime: z.string(),
  preparing: z.array(DisplayOrderCardSchema),
  ready: z.array(DisplayOrderCardSchema),
  offers: z.array(DisplayOfferCardSchema),
});
export type DisplayBoardResponse = z.infer<typeof DisplayBoardResponseSchema>;

export const DeviceTokenViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  purpose: z.string(),
  active: z.boolean(),
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
});
export type DeviceTokenView = z.infer<typeof DeviceTokenViewSchema>;

export const CreateDeviceTokenRequestSchema = z.object({
  name: z.string().trim().min(2, 'Device name is required').max(80),
  purpose: z.enum(['HALL_DISPLAY', 'PRINT_BRIDGE']).default('HALL_DISPLAY'),
});
export type CreateDeviceTokenRequest = z.infer<typeof CreateDeviceTokenRequestSchema>;

export const CreateDeviceTokenResponseSchema = z.object({
  token: DeviceTokenViewSchema,
  rawToken: z.string(),
});
export type CreateDeviceTokenResponse = z.infer<typeof CreateDeviceTokenResponseSchema>;

export const DeviceTokenListResponseSchema = z.object({
  tokens: z.array(DeviceTokenViewSchema),
});
export type DeviceTokenListResponse = z.infer<typeof DeviceTokenListResponseSchema>;
