import { z } from 'zod';
import { PaymentMethodSchema, TableStatusSchema } from '../enums.js';
import { PaymentSummarySchema, StaffOrderViewSchema } from './pos.js';

export { PaymentSummarySchema, type PaymentSummary } from './pos.js';

export const SettlePaymentRequestSchema = z.object({
  method: PaymentMethodSchema,
  tenderedMinor: z.number().int().nonnegative().optional(),
  splitGuests: z.number().int().min(2).max(20).optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  expectedVersion: z.number().int().positive().optional(),
  providerRef: z.string().trim().max(200).optional(),
});
export type SettlePaymentRequest = z.infer<typeof SettlePaymentRequestSchema>;

export const VisitRecordSummarySchema = z.object({
  id: z.string(),
  tableSessionId: z.string(),
  tableNumber: z.number().int(),
  guestName: z.string().nullable(),
  partySize: z.number().int().nullable(),
  itemsCount: z.number().int(),
  totalMinor: z.number().int(),
  paymentMethods: z.array(z.string()),
  durationMin: z.number().int(),
  visitedAt: z.string(),
});
export type VisitRecordSummary = z.infer<typeof VisitRecordSummarySchema>;

export const SettlePaymentResponseSchema = z.object({
  order: StaffOrderViewSchema,
  payment: PaymentSummarySchema,
  tableSessionClosed: z.boolean(),
  freedTableNumber: z.number().int().nullable(),
  newTableStatus: TableStatusSchema.nullable(),
  completedReservationId: z.string().nullable(),
  visitRecord: VisitRecordSummarySchema.nullable(),
});
export type SettlePaymentResponse = z.infer<typeof SettlePaymentResponseSchema>;

export const ReceiptRestaurantInfoSchema = z.object({
  name: z.string(),
  tagline: z.string(),
  addressLine1: z.string(),
  cityPostcode: z.string(),
  phone: z.string(),
  vatNumber: z.string().nullable(),
  currencySymbol: z.string(),
  vatRateBp: z.number().int(),
  pricesIncludeVat: z.boolean(),
  timezone: z.string(),
});
export type ReceiptRestaurantInfo = z.infer<typeof ReceiptRestaurantInfoSchema>;

export const ReceiptResponseSchema = z.object({
  restaurant: ReceiptRestaurantInfoSchema,
  order: StaffOrderViewSchema,
  plainText: z.string(),
});
export type ReceiptResponse = z.infer<typeof ReceiptResponseSchema>;

export const DailySalesSummaryResponseSchema = z.object({
  date: z.string(),
  currencySymbol: z.string(),
  revenueMinor: z.number().int(),
  ordersCount: z.number().int(),
  paidOrdersCount: z.number().int(),
  unpaidOrdersCount: z.number().int(),
  unpaidMinor: z.number().int(),
  cashMinor: z.number().int(),
  cardMinor: z.number().int(),
  splitMinor: z.number().int(),
  stripeMinor: z.number().int(),
  vatMinor: z.number().int(),
  averageOrderMinor: z.number().int(),
  orders: z.array(StaffOrderViewSchema),
});
export type DailySalesSummaryResponse = z.infer<typeof DailySalesSummaryResponseSchema>;
