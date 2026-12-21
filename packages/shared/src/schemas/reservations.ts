import { z } from 'zod';
import { ReservationStatusSchema, TableStatusSchema } from '../enums.js';
import { TranslationsMapSchema } from './menu.js';

export const FloorTableSlotSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  seats: z.number().int(),
  posX: z.number().int(),
  posY: z.number().int(),
  status: TableStatusSchema,
  reservedTime: z.string().nullable(),
});
export type FloorTableSlot = z.infer<typeof FloorTableSlotSchema>;

export const FloorZoneWithTablesSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
  translations: TranslationsMapSchema,
  tables: z.array(FloorTableSlotSchema),
});
export type FloorZoneWithTables = z.infer<typeof FloorZoneWithTablesSchema>;

export const PublicBookedItemSchema = z.object({
  time: z.string(),
  tableNumber: z.number().int(),
  guestInitial: z.string(),
  partySize: z.number().int(),
  isThisSlot: z.boolean(),
});
export type PublicBookedItem = z.infer<typeof PublicBookedItemSchema>;

export const FloorAvailabilityResponseSchema = z.object({
  date: z.string(),
  time: z.string(),
  slots: z.array(z.string()),
  isClosed: z.boolean(),
  closedReason: z.string().nullable(),
  bookingMinutes: z.number().int(),
  maxPartySize: z.number().int(),
  zones: z.array(FloorZoneWithTablesSchema),
  upcomingBookings: z.array(PublicBookedItemSchema),
});
export type FloorAvailabilityResponse = z.infer<typeof FloorAvailabilityResponseSchema>;

export const CreateReservationRequestSchema = z.object({
  tableNumber: z.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Time must be HH:mm'),
  partySize: z.number().int().min(1).max(20),
  guestName: z.string().trim().min(1, 'Name is required').max(120),
  guestPhone: z.string().trim().min(7, 'Valid phone number is required').max(40),
  guestEmail: z.string().trim().email('Valid email address is required').max(200),
  notes: z.string().trim().max(500).optional(),
  marketingConsent: z.boolean().optional(),
});
export type CreateReservationRequest = z.infer<typeof CreateReservationRequestSchema>;

export const ReservationPassResponseSchema = z.object({
  id: z.string(),
  ref: z.string(),
  status: ReservationStatusSchema,
  tableNumber: z.number().int(),
  seats: z.number().int(),
  date: z.string(),
  time: z.string(),
  partySize: z.number().int(),
  guestName: z.string(),
  notes: z.string().nullable(),
  manageToken: z.string(),
  managePath: z.string(),
});
export type ReservationPassResponse = z.infer<typeof ReservationPassResponseSchema>;

export const ManageReservationResponseSchema = z.object({
  ref: z.string(),
  status: ReservationStatusSchema,
  tableNumber: z.number().int(),
  seats: z.number().int(),
  date: z.string(),
  time: z.string(),
  partySize: z.number().int(),
  guestName: z.string(),
  notes: z.string().nullable(),
  canModify: z.boolean(),
  canCancel: z.boolean(),
});
export type ManageReservationResponse = z.infer<typeof ManageReservationResponseSchema>;

export const UpdateReservationRequestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  partySize: z.number().int().min(1).max(20).optional(),
  tableNumber: z.number().int().positive().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
});
export type UpdateReservationRequest = z.infer<typeof UpdateReservationRequestSchema>;

export const StaffReservationSchema = z.object({
  id: z.string(),
  ref: z.string(),
  tableId: z.string(),
  tableNumber: z.number().int(),
  date: z.string(),
  time: z.string(),
  partySize: z.number().int(),
  guestName: z.string(),
  guestPhone: z.string(),
  guestEmail: z.string(),
  notes: z.string().nullable(),
  status: ReservationStatusSchema,
  source: z.string(),
});
export type StaffReservation = z.infer<typeof StaffReservationSchema>;

export const StaffFloorTableSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  seats: z.number().int(),
  zoneKey: z.string(),
  zoneName: z.string(),
  posX: z.number().int(),
  posY: z.number().int(),
  status: TableStatusSchema,
  mergedGroupId: z.string().nullable(),
  activeSessionId: z.string().nullable(),
  activeReservationId: z.string().nullable(),
  openOrdersCount: z.number().int(),
});
export type StaffFloorTable = z.infer<typeof StaffFloorTableSchema>;

export const StaffFloorResponseSchema = z.object({
  date: z.string(),
  zones: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      name: z.string(),
      sortOrder: z.number().int(),
    }),
  ),
  tables: z.array(StaffFloorTableSchema),
  reservations: z.array(StaffReservationSchema),
});
export type StaffFloorResponse = z.infer<typeof StaffFloorResponseSchema>;

export const SeatWalkInRequestSchema = z.object({
  partySize: z.number().int().min(1).max(20),
});
export type SeatWalkInRequest = z.infer<typeof SeatWalkInRequestSchema>;

export const MoveTableRequestSchema = z.object({
  targetTableId: z.string().min(1),
});
export type MoveTableRequest = z.infer<typeof MoveTableRequestSchema>;

export const MergeTablesRequestSchema = z.object({
  tableIds: z.array(z.string().min(1)).min(1).max(12),
});
export type MergeTablesRequest = z.infer<typeof MergeTablesRequestSchema>;
