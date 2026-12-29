import { z } from 'zod';
import {
  AllergenSchema,
  OrderLineStatusSchema,
  OrderSourceSchema,
  OrderStatusSchema,
  OrderTypeSchema,
  PaymentMethodSchema,
  PaymentStatusSchema,
  PrepStationSchema,
} from '../enums.js';

export const PosOrderTypeSchema = z.enum(['DINE_IN', 'TAKEAWAY', 'DELIVERY']);
export type PosOrderType = z.infer<typeof PosOrderTypeSchema>;

export const PosOrderLineInputSchema = z.object({
  menuItemId: z.string().min(1),
  qty: z.number().int().min(1).max(50),
  selectedOptionIds: z.array(z.string().min(1)).max(12).default([]),
  kitchenNote: z.string().trim().max(300).optional(),
  askPriceMinor: z.number().int().nonnegative().optional(),
});
export type PosOrderLineInput = z.infer<typeof PosOrderLineInputSchema>;

export const UpsertPosOrderRequestSchema = z.object({
  type: PosOrderTypeSchema,
  tableNumber: z.number().int().positive().nullable().optional(),
  promoCode: z.string().trim().max(40).optional(),
  discountPercentOff: z.number().int().min(0).max(100).default(0),
  discountFixedMinor: z.number().int().nonnegative().default(0),
  serviceChargeBp: z.number().int().min(0).max(5000).default(0),
  guestName: z.string().trim().max(120).optional(),
  expectedVersion: z.number().int().positive().optional(),
  lines: z.array(PosOrderLineInputSchema).min(1).max(100),
});
export type UpsertPosOrderRequest = z.infer<typeof UpsertPosOrderRequestSchema>;

export const OrderStatusEventViewSchema = z.object({
  id: z.string(),
  fromStatus: OrderStatusSchema.nullable(),
  toStatus: OrderStatusSchema,
  staffId: z.string().nullable(),
  reason: z.string().nullable(),
  createdAt: z.string(),
});
export type OrderStatusEventView = z.infer<typeof OrderStatusEventViewSchema>;

export const StaffOrderLineViewSchema = z.object({
  id: z.string(),
  menuItemId: z.string().nullable(),
  name: z.string(),
  unitPriceMinor: z.number().int(),
  qty: z.number().int(),
  isAskPrice: z.boolean(),
  modifiers: z.array(z.string()),
  allergens: z.array(AllergenSchema),
  kitchenNote: z.string().nullable(),
  prepStation: PrepStationSchema,
  status: OrderLineStatusSchema,
  isUpdatedLine: z.boolean(),
});
export type StaffOrderLineView = z.infer<typeof StaffOrderLineViewSchema>;

export const PaymentSummarySchema = z.object({
  id: z.string(),
  method: PaymentMethodSchema,
  status: PaymentStatusSchema,
  amountMinor: z.number().int(),
  tenderedMinor: z.number().int().nullable(),
  changeMinor: z.number().int().nullable(),
  splitGuests: z.number().int().nullable(),
  providerRef: z.string().nullable(),
  paidAt: z.string(),
});
export type PaymentSummary = z.infer<typeof PaymentSummarySchema>;

export const StaffOrderViewSchema = z.object({
  id: z.string(),
  orderNumber: z.number().int(),
  type: OrderTypeSchema,
  source: OrderSourceSchema,
  status: OrderStatusSchema,
  version: z.number().int(),
  isUpdated: z.boolean(),
  requiresApproval: z.boolean().default(false),
  geoDistanceMeters: z.number().int().nullable().default(null),
  geoWarning: z.string().nullable().default(null),
  tableNumber: z.number().int().nullable(),
  guestInitial: z.string().nullable(),
  subtotalMinor: z.number().int(),
  discountMinor: z.number().int(),
  discountLabel: z.string().nullable(),
  serviceChargeBp: z.number().int(),
  serviceMinor: z.number().int(),
  netMinor: z.number().int(),
  vatMinor: z.number().int(),
  totalMinor: z.number().int(),
  isPaid: z.boolean(),
  paidAt: z.string().nullable(),
  payments: z.array(PaymentSummarySchema),
  receivedAt: z.string(),
  preparingAt: z.string().nullable(),
  readyAt: z.string().nullable(),
  servedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  lines: z.array(StaffOrderLineViewSchema),
  statusEvents: z.array(OrderStatusEventViewSchema),
});
export type StaffOrderView = z.infer<typeof StaffOrderViewSchema>;

export const KitchenOrdersResponseSchema = z.object({
  orders: z.array(StaffOrderViewSchema),
  kdsWarnMinutes: z.number().int(),
  kdsLateMinutes: z.number().int(),
  kdsCompletedHideMinutes: z.number().int().min(1).max(240).default(10),
  serverTime: z.string(),
});
export type KitchenOrdersResponse = z.infer<typeof KitchenOrdersResponseSchema>;

export const TransitionOrderRequestSchema = z.object({
  targetStatus: OrderStatusSchema,
  expectedVersion: z.number().int().positive().optional(),
  isUndo: z.boolean().optional(),
  reason: z.string().trim().max(300).optional(),
});
export type TransitionOrderRequest = z.infer<typeof TransitionOrderRequestSchema>;

export const CancelOrderRequestSchema = z.object({
  targetStatus: z.enum(['CANCELLED', 'VOIDED']),
  reason: z.string().trim().min(2, 'Reason is required').max(300),
  managerPin: z.string().trim().regex(/^\d{4,8}$/, 'Manager PIN must be 4 to 8 digits'),
  expectedVersion: z.number().int().positive().optional(),
});
export type CancelOrderRequest = z.infer<typeof CancelOrderRequestSchema>;

export const UpdateOrderLineStatusRequestSchema = z.object({
  status: OrderLineStatusSchema,
});
export type UpdateOrderLineStatusRequest = z.infer<typeof UpdateOrderLineStatusRequestSchema>;

export const HeldTicketSchema = z.object({
  id: z.string(),
  label: z.string(),
  payload: z.record(z.string(), z.unknown()),
  heldAt: z.string(),
});
export type HeldTicket = z.infer<typeof HeldTicketSchema>;

export const HeldTicketsListResponseSchema = z.object({
  held: z.array(HeldTicketSchema),
});
export type HeldTicketsListResponse = z.infer<typeof HeldTicketsListResponseSchema>;

export const CreateHeldTicketRequestSchema = z.object({
  label: z.string().trim().min(1).max(120),
  payload: z.record(z.string(), z.unknown()),
});
export type CreateHeldTicketRequest = z.infer<typeof CreateHeldTicketRequestSchema>;

export const RejectPendingOrderRequestSchema = z.object({
  reason: z.string().trim().min(2).max(200).default('Rejected at counter'),
});
export type RejectPendingOrderRequest = z.infer<typeof RejectPendingOrderRequestSchema>;
