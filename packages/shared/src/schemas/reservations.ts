import { z } from 'zod';
import {
  FloorFixtureTypeSchema,
  ReservationStatusSchema,
  TableShapeSchema,
  TableStatusSchema,
  WaitlistStatusSchema,
} from '../enums.js';
import { TranslationsMapSchema } from './menu.js';

export const PanoramaSpotLinkSchema = z.object({
  targetSpotId: z.string().min(1),
  label: z.string().trim().min(1).max(60),
  yaw: z.number().min(-180).max(180),
  pitch: z.number().min(-85).max(85),
});
export type PanoramaSpotLink = z.infer<typeof PanoramaSpotLinkSchema>;

export const PanoramaSpotSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  panorama360Url: z.string().trim().max(2_400_000),
  mapX: z.number().int().min(0).max(2000).default(480),
  mapY: z.number().int().min(0).max(1400).default(280),
  links: z.array(PanoramaSpotLinkSchema).default([]),
});
export type PanoramaSpot = z.infer<typeof PanoramaSpotSchema>;

export const FloorFixtureSchema = z.object({
  id: z.string().min(1),
  type: FloorFixtureTypeSchema,
  label: z.string().trim().min(1).max(60),
  x: z.number().int().min(0).max(2000),
  y: z.number().int().min(0).max(1400),
  width: z.number().int().min(16).max(1600),
  height: z.number().int().min(16).max(1200),
  rotationDeg: z.number().int().min(-360).max(360).default(0),
});
export type FloorFixture = z.infer<typeof FloorFixtureSchema>;

export const PublicFloorSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  level: z.number().int(),
  canvasWidth: z.number().int(),
  canvasHeight: z.number().int(),
  fixtures: z.array(FloorFixtureSchema).default([]),
  blueprintUrl: z.string().nullable().default(null),
  panorama360Url: z.string().nullable().default(null),
  panoramaSpots: z.array(PanoramaSpotSchema).default([]),
  sortOrder: z.number().int(),
});
export type PublicFloor = z.infer<typeof PublicFloorSchema>;

export const FloorTableSlotSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  label: z.string().nullable().default(null),
  minSeats: z.number().int().min(1).default(1),
  seats: z.number().int(),
  floorId: z.string().nullable().default(null),
  zoneId: z.string().default(''),
  zoneName: z.string().default(''),
  shape: TableShapeSchema.default('RECTANGLE'),
  posX: z.number().int(),
  posY: z.number().int(),
  width: z.number().int().default(124),
  height: z.number().int().default(84),
  rotationDeg: z.number().int().default(0),
  panoYaw: z.number().nullable().default(null),
  panoPitch: z.number().nullable().default(null),
  panoSpotId: z.string().nullable().default(null),
  viewPhotoUrl: z.string().nullable().default(null),
  status: TableStatusSchema,
  reservedTime: z.string().nullable(),
  heldUntil: z.string().nullable().default(null),
});
export type FloorTableSlot = z.infer<typeof FloorTableSlotSchema>;

export const FloorZoneWithTablesSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  floorId: z.string().nullable().default(null),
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

export const CombinableGroupViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  floorId: z.string().nullable().default(null),
  tableIds: z.array(z.string()),
  tableNumbers: z.array(z.number().int()),
  minSeats: z.number().int(),
  maxSeats: z.number().int(),
  available: z.boolean(),
});
export type CombinableGroupView = z.infer<typeof CombinableGroupViewSchema>;

export const CreateTableHoldRequestSchema = z.object({
  tableNumber: z.number().int().positive().optional(),
  combinationId: z.string().min(1).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  partySize: z.number().int().min(1).max(20),
  holdToken: z.string().min(8).max(128).optional(),
});
export type CreateTableHoldRequest = z.infer<typeof CreateTableHoldRequestSchema>;

export const TableHoldResponseSchema = z.object({
  holdToken: z.string(),
  tableIds: z.array(z.string()),
  tableNumbers: z.array(z.number().int()),
  expiresAt: z.string(),
});
export type TableHoldResponse = z.infer<typeof TableHoldResponseSchema>;

export const JoinWaitlistRequestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  partySize: z.number().int().min(1).max(20),
  preferredFloorId: z.string().min(1).optional(),
  preferredZoneId: z.string().min(1).optional(),
  guestName: z.string().trim().min(1).max(120),
  guestPhone: z.string().trim().min(7).max(40),
  guestEmail: z.string().trim().email().max(200),
  notes: z.string().trim().max(500).optional(),
});
export type JoinWaitlistRequest = z.infer<typeof JoinWaitlistRequestSchema>;

export const WaitlistEntryViewSchema = z.object({
  id: z.string(),
  date: z.string(),
  time: z.string(),
  partySize: z.number().int(),
  preferredFloorId: z.string().nullable().default(null),
  preferredZoneId: z.string().nullable().default(null),
  guestName: z.string(),
  guestPhone: z.string().optional(),
  guestEmail: z.string().optional(),
  notes: z.string().nullable().default(null),
  status: WaitlistStatusSchema,
  offeredTableId: z.string().nullable().default(null),
  offeredTableNumber: z.number().int().nullable().default(null),
  offerExpiresAt: z.string().nullable().default(null),
  createdAt: z.string(),
});
export type WaitlistEntryView = z.infer<typeof WaitlistEntryViewSchema>;

export const ClaimWaitlistResponseSchema = z.object({
  id: z.string(),
  date: z.string(),
  time: z.string(),
  partySize: z.number().int(),
  guestName: z.string(),
  status: WaitlistStatusSchema,
  offeredTableNumber: z.number().int().nullable().default(null),
  offerExpiresAt: z.string().nullable().default(null),
  canClaim: z.boolean(),
});
export type ClaimWaitlistResponse = z.infer<typeof ClaimWaitlistResponseSchema>;

export const FloorAvailabilityResponseSchema = z.object({
  date: z.string(),
  time: z.string(),
  slots: z.array(z.string()),
  isClosed: z.boolean(),
  closedReason: z.string().nullable(),
  bookingMinutes: z.number().int(),
  maxPartySize: z.number().int(),
  allowGuestTablePick: z.boolean().default(true),
  floor360Enabled: z.boolean().default(true),
  floors: z.array(PublicFloorSchema).default([]),
  zones: z.array(FloorZoneWithTablesSchema),
  combinations: z.array(CombinableGroupViewSchema).default([]),
  upcomingBookings: z.array(PublicBookedItemSchema),
});
export type FloorAvailabilityResponse = z.infer<typeof FloorAvailabilityResponseSchema>;

export const CreateReservationRequestSchema = z.object({
  tableNumber: z.number().int().positive().optional(),
  combinationId: z.string().min(1).optional(),
  holdToken: z.string().min(8).max(128).optional(),
  preferredFloorId: z.string().min(1).optional(),
  preferredZoneId: z.string().min(1).optional(),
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
  label: z.string().nullable().default(null),
  minSeats: z.number().int().min(1).default(1),
  seats: z.number().int(),
  floorId: z.string().nullable().default(null),
  floorName: z.string().default(''),
  zoneKey: z.string(),
  zoneName: z.string(),
  shape: TableShapeSchema.default('RECTANGLE'),
  posX: z.number().int(),
  posY: z.number().int(),
  width: z.number().int().default(124),
  height: z.number().int().default(84),
  rotationDeg: z.number().int().default(0),
  panoYaw: z.number().nullable().default(null),
  panoPitch: z.number().nullable().default(null),
  panoSpotId: z.string().nullable().default(null),
  viewPhotoUrl: z.string().nullable().default(null),
  status: TableStatusSchema,
  mergedGroupId: z.string().nullable(),
  activeSessionId: z.string().nullable(),
  activeReservationId: z.string().nullable(),
  openOrdersCount: z.number().int(),
});
export type StaffFloorTable = z.infer<typeof StaffFloorTableSchema>;

export const StaffFloorResponseSchema = z.object({
  date: z.string(),
  floors: z.array(PublicFloorSchema).default([]),
  zones: z.array(
    z.object({
      id: z.string(),
      key: z.string(),
      name: z.string(),
      floorId: z.string().nullable().default(null),
      sortOrder: z.number().int(),
    }),
  ),
  tables: z.array(StaffFloorTableSchema),
  reservations: z.array(StaffReservationSchema),
  waitlist: z.array(WaitlistEntryViewSchema).default([]),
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
