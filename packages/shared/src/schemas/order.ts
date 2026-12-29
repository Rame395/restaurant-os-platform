import { z } from 'zod';
import { AllergenSchema, OrderStatusSchema, OrderTypeSchema } from '../enums.js';

export const OnlineOrderTypeSchema = z.enum(['DINE_IN', 'COLLECTION', 'DELIVERY']);
export type OnlineOrderType = z.infer<typeof OnlineOrderTypeSchema>;

export const CreateOnlineOrderLineSchema = z.object({
  menuItemId: z.string().min(1),
  qty: z.number().int().min(1).max(50),
  selectedOptionIds: z.array(z.string().min(1)).max(12).default([]),
  kitchenNote: z.string().trim().max(300).optional(),
});
export type CreateOnlineOrderLine = z.infer<typeof CreateOnlineOrderLineSchema>;

export const CreateOnlineOrderRequestSchema = z
  .object({
    type: OnlineOrderTypeSchema,
    tableNumber: z.number().int().positive().nullable().optional(),
    qrSig: z.string().trim().max(128).optional(),
    guestLat: z.number().min(-90).max(90).optional(),
    guestLng: z.number().min(-180).max(180).optional(),
    tableCode: z.string().trim().max(16).optional(),
    guestName: z.string().trim().min(1, 'Name is required').max(120),
    guestPhone: z.string().trim().max(40).optional(),
    deliveryAddress: z.string().trim().max(300).optional(),
    promoCode: z.string().trim().max(40).optional(),
    marketingConsent: z.boolean().optional(),
    lines: z.array(CreateOnlineOrderLineSchema).min(1, 'Order must contain at least one item').max(100),
  })
  .superRefine((data, ctx) => {
    if (data.type !== 'DINE_IN' && (!data.guestPhone || data.guestPhone.replace(/\D/g, '').length < 7)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['guestPhone'],
        message: 'A valid contact phone number is required for collection and delivery orders',
      });
    }
    if (data.type === 'DELIVERY' && (!data.deliveryAddress || data.deliveryAddress.trim().length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deliveryAddress'],
        message: 'Delivery address is required for delivery orders',
      });
    }
  });
export type CreateOnlineOrderRequest = z.infer<typeof CreateOnlineOrderRequestSchema>;

export const CreateOnlineOrderResponseSchema = z.object({
  orderId: z.string(),
  orderNumber: z.number().int(),
  publicToken: z.string(),
  status: OrderStatusSchema,
  requiresApproval: z.boolean().default(false),
  subtotalMinor: z.number().int(),
  discountMinor: z.number().int(),
  discountLabel: z.string().nullable(),
  vatMinor: z.number().int(),
  totalMinor: z.number().int(),
  createdAt: z.string(),
});
export type CreateOnlineOrderResponse = z.infer<typeof CreateOnlineOrderResponseSchema>;

export const OrderTrackLineSchema = z.object({
  id: z.string(),
  name: z.string(),
  qty: z.number().int(),
  unitPriceMinor: z.number().int(),
  isAskPrice: z.boolean(),
  modifiers: z.array(z.string()),
  allergens: z.array(AllergenSchema),
  kitchenNote: z.string().nullable(),
  status: z.string(),
});

export const OrderTrackResponseSchema = z.object({
  orderNumber: z.number().int(),
  status: OrderStatusSchema,
  requiresApproval: z.boolean().default(false),
  type: OrderTypeSchema,
  tableNumber: z.number().int().nullable(),
  guestInitial: z.string().nullable(),
  receivedAt: z.string(),
  preparingAt: z.string().nullable(),
  readyAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  subtotalMinor: z.number().int(),
  discountMinor: z.number().int(),
  discountLabel: z.string().nullable(),
  vatMinor: z.number().int(),
  totalMinor: z.number().int(),
  isPaid: z.boolean(),
  lines: z.array(OrderTrackLineSchema),
});
export type OrderTrackResponse = z.infer<typeof OrderTrackResponseSchema>;
