import { z } from 'zod';
import {
  AllergenSchema,
  OrderSourceSchema,
  OrderTypeSchema,
  PrepStationSchema,
} from '../enums.js';
import { PrintConfigSchema } from './settings.js';

export const PrintJobTypeSchema = z.enum(['KOT', 'BOT', 'RECEIPT']);
export type PrintJobType = z.infer<typeof PrintJobTypeSchema>;

export const PrintTicketKindSchema = z.enum(['NEW', 'ADDON', 'VOID', 'REPRINT']);
export type PrintTicketKind = z.infer<typeof PrintTicketKindSchema>;

export const PrintJobStatusSchema = z.enum(['PENDING', 'PRINTED', 'FAILED', 'CANCELLED']);
export type PrintJobStatus = z.infer<typeof PrintJobStatusSchema>;

export const PrintJobLineSnapshotSchema = z.object({
  menuItemId: z.string().nullable().optional(),
  qty: z.number().int().positive(),
  name: z.string(),
  modifiers: z.array(z.string()).default([]),
  allergens: z.array(AllergenSchema).default([]),
  kitchenNote: z.string().nullable().default(null),
  prepStation: PrepStationSchema.default('WOK'),
  unitPriceMinor: z.number().int().nonnegative().optional(),
  deltaType: z.enum(['ADD', 'VOID']).default('ADD'),
});
export type PrintJobLineSnapshot = z.infer<typeof PrintJobLineSnapshotSchema>;

export const PrintJobViewSchema = z.object({
  id: z.string(),
  jobType: PrintJobTypeSchema,
  ticketKind: PrintTicketKindSchema,
  ticketNumber: z.string(),
  orderId: z.string().nullable(),
  orderNumber: z.number().int(),
  tableNumber: z.number().int().nullable(),
  orderType: OrderTypeSchema,
  orderSource: OrderSourceSchema,
  waiterName: z.string().nullable(),
  guestName: z.string().nullable(),
  status: PrintJobStatusSchema,
  copies: z.number().int().min(1).max(3),
  paperWidthMm: z.number().int(),
  lines: z.array(PrintJobLineSnapshotSchema),
  headerNote: z.string().nullable(),
  errorMessage: z.string().nullable(),
  printedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type PrintJobView = z.infer<typeof PrintJobViewSchema>;

export const PrintQueueResponseSchema = z.object({
  jobs: z.array(PrintJobViewSchema),
  pendingCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  printConfig: PrintConfigSchema,
  restaurantName: z.string(),
  currencySymbol: z.string(),
  timezone: z.string(),
});
export type PrintQueueResponse = z.infer<typeof PrintQueueResponseSchema>;

export const UpdatePrintJobStatusRequestSchema = z.object({
  status: PrintJobStatusSchema,
  errorMessage: z.string().trim().max(240).nullable().optional(),
});
export type UpdatePrintJobStatusRequest = z.infer<typeof UpdatePrintJobStatusRequestSchema>;

export const PrintRawBtResponseSchema = z.object({
  jobId: z.string(),
  ticketNumber: z.string(),
  base64: z.string(),
  rawBtUri: z.string(),
});
export type PrintRawBtResponse = z.infer<typeof PrintRawBtResponseSchema>;

export const PrintBridgePendingJobSchema = PrintJobViewSchema.extend({
  escposBase64: z.string(),
});
export type PrintBridgePendingJob = z.infer<typeof PrintBridgePendingJobSchema>;

export const PrintBridgePendingResponseSchema = z.object({
  jobs: z.array(PrintBridgePendingJobSchema),
  serverTime: z.string(),
});
export type PrintBridgePendingResponse = z.infer<typeof PrintBridgePendingResponseSchema>;
