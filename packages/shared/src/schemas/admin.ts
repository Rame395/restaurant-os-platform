import { z } from 'zod';
import {
  AllergenSchema,
  OfferTypeSchema,
  PrepStationSchema,
  StaffPermissionSchema,
  StaffRoleSchema,
  TableShapeSchema,
  TableStatusSchema,
} from '../enums.js';
import { FloorFixtureSchema, PanoramaSpotSchema } from './reservations.js';
import {
  FeatureFlagsSchema,
  GuestHubConfigSchema,
  OpeningHoursItemSchema,
  PrintConfigSchema,
  QrOrderGuardConfigSchema,
  SiteConfigSchema,
  SocialLinksSchema,
  ThemeTokensSchema,
} from './settings.js';

/* ---------- Admin Menu ---------- */

export const AdminMenuCategoryViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
  translations: z.record(z.string(), z.string()),
});
export type AdminMenuCategoryView = z.infer<typeof AdminMenuCategoryViewSchema>;

export const AdminMenuCategoryInputSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Category key must be lowercase alphanumeric/hyphen')
    .min(2)
    .max(40),
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(999).default(20),
  isActive: z.boolean().default(true),
  translations: z.record(z.string(), z.string()).default({}),
});
export type AdminMenuCategoryInput = z.infer<typeof AdminMenuCategoryInputSchema>;

export const AdminMenuCategoryUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
});
export type AdminMenuCategoryUpdate = z.infer<typeof AdminMenuCategoryUpdateSchema>;

export const AdminCategoryDiscountInputSchema = z.object({
  mode: z.enum(['CLEAR', 'PERCENT']),
  offerPercentOff: z.number().int().min(1).max(90).nullable().optional(),
  offerLabel: z.string().trim().max(40).nullable().optional(),
  offerStartsAt: z.string().datetime().nullable().optional(),
  offerEndsAt: z.string().datetime().nullable().optional(),
});
export type AdminCategoryDiscountInput = z.infer<typeof AdminCategoryDiscountInputSchema>;

export const AdminCategoryDiscountResponseSchema = z.object({
  updatedCount: z.number().int().nonnegative(),
});
export type AdminCategoryDiscountResponse = z.infer<typeof AdminCategoryDiscountResponseSchema>;

export const AdminModifierOptionViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  label: z.string(),
  priceMinor: z.number().int(),
  isDefault: z.boolean(),
  sortOrder: z.number().int(),
});
export type AdminModifierOptionView = z.infer<typeof AdminModifierOptionViewSchema>;

export const AdminModifierGroupViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  required: z.boolean(),
  multiSelect: z.boolean(),
  sortOrder: z.number().int(),
  options: z.array(AdminModifierOptionViewSchema),
});
export type AdminModifierGroupView = z.infer<typeof AdminModifierGroupViewSchema>;

export const AdminModifierOptionInputSchema = z.object({
  label: z.string().trim().min(1).max(80),
  priceMinor: z.number().int().min(0).max(100_000).default(0),
  isDefault: z.boolean().default(false),
});
export type AdminModifierOptionInput = z.infer<typeof AdminModifierOptionInputSchema>;

export const AdminModifierGroupInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  required: z.boolean().default(false),
  multiSelect: z.boolean().default(false),
  options: z.array(AdminModifierOptionInputSchema).min(1).max(20),
});
export type AdminModifierGroupInput = z.infer<typeof AdminModifierGroupInputSchema>;

export const AdminMenuItemViewSchema = z.object({
  id: z.string(),
  slug: z.string(),
  categoryId: z.string(),
  categoryKey: z.string(),
  categoryName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  priceMinor: z.number().int().nullable(),
  offerPriceMinor: z.number().int().nonnegative().nullable().optional(),
  offerPercentOff: z.number().int().min(1).max(90).nullable().optional(),
  offerLabel: z.string().nullable().optional(),
  offerStartsAt: z.string().nullable().optional(),
  offerEndsAt: z.string().nullable().optional(),
  effectivePriceMinor: z.number().int().nullable().optional(),
  hasActiveOffer: z.boolean().optional(),
  offerBadge: z.string().nullable().optional(),
  subgroup: z.string().nullable(),
  hasProtein: z.boolean(),
  hasBase: z.boolean(),
  hasSpice: z.boolean(),
  isAvailable: z.boolean(),
  isSpecial: z.boolean(),
  stockRemaining: z.number().int().nonnegative().nullable().optional(),
  sortOrder: z.number().int(),
  imageUrl: z.string().nullable(),
  prepStation: PrepStationSchema,
  allergens: z.array(AllergenSchema),
  translations: z.record(z.string(), z.string()),
  modifierGroupIds: z.array(z.string()),
});
export type AdminMenuItemView = z.infer<typeof AdminMenuItemViewSchema>;

export const AdminMenuResponseSchema = z.object({
  categories: z.array(AdminMenuCategoryViewSchema),
  items: z.array(AdminMenuItemViewSchema),
  modifierGroups: z.array(AdminModifierGroupViewSchema),
});
export type AdminMenuResponse = z.infer<typeof AdminMenuResponseSchema>;

export const AdminMenuItemInputSchema = z.object({
  categoryId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).nullable().optional(),
  priceMinor: z.number().int().nonnegative().nullable().optional(),
  offerPriceMinor: z.number().int().nonnegative().nullable().optional(),
  offerPercentOff: z.number().int().min(1).max(90).nullable().optional(),
  offerLabel: z.string().trim().max(40).nullable().optional(),
  offerStartsAt: z.string().datetime().nullable().optional(),
  offerEndsAt: z.string().datetime().nullable().optional(),
  subgroup: z.string().trim().max(60).nullable().optional(),
  imageUrl: z.string().trim().max(350_000).nullable().optional(),
  sortOrder: z.number().int().min(0).max(9999).optional(),
  hasProtein: z.boolean().default(false),
  hasBase: z.boolean().default(false),
  hasSpice: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
  isSpecial: z.boolean().default(false),
  stockRemaining: z.number().int().nonnegative().max(10_000).nullable().optional(),
  prepStation: PrepStationSchema.default('WOK'),
  allergens: z.array(AllergenSchema).default([]),
  translations: z.record(z.string(), z.string()).optional(),
  modifierGroupIds: z.array(z.string().min(1)).optional(),
});
export type AdminMenuItemInput = z.infer<typeof AdminMenuItemInputSchema>;

export const ToggleMenuAvailabilityRequestSchema = z.object({
  isAvailable: z.boolean(),
});
export type ToggleMenuAvailabilityRequest = z.infer<typeof ToggleMenuAvailabilityRequestSchema>;

/* ---------- Admin Floors, Tables & Zones ---------- */

export const AdminFloorViewSchema = z.object({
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
  isActive: z.boolean(),
  sortOrder: z.number().int(),
  tableCount: z.number().int().default(0),
});
export type AdminFloorView = z.infer<typeof AdminFloorViewSchema>;

export const AdminFloorInputSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Floor key must be lowercase alphanumeric/hyphen')
    .min(2)
    .max(40),
  name: z.string().trim().min(2).max(80),
  level: z.number().int().min(-5).max(50).default(0),
  canvasWidth: z.number().int().min(480).max(2000).default(960),
  canvasHeight: z.number().int().min(320).max(1400).default(560),
  fixtures: z.array(FloorFixtureSchema).default([]),
  blueprintUrl: z.string().trim().max(2_400_000).nullable().optional(),
  panorama360Url: z.string().trim().max(2_400_000).nullable().optional(),
  panoramaSpots: z.array(PanoramaSpotSchema).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(10),
});
export type AdminFloorInput = z.infer<typeof AdminFloorInputSchema>;

export const AdminFloorUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  level: z.number().int().min(-5).max(50).optional(),
  canvasWidth: z.number().int().min(480).max(2000).optional(),
  canvasHeight: z.number().int().min(320).max(1400).optional(),
  fixtures: z.array(FloorFixtureSchema).optional(),
  blueprintUrl: z.string().trim().max(2_400_000).nullable().optional(),
  panorama360Url: z.string().trim().max(2_400_000).nullable().optional(),
  panoramaSpots: z.array(PanoramaSpotSchema).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});
export type AdminFloorUpdate = z.infer<typeof AdminFloorUpdateSchema>;

export const AdminFloorLayoutTableItemSchema = z.object({
  id: z.string().min(1),
  posX: z.number().int().min(0).max(2000),
  posY: z.number().int().min(0).max(1400),
  width: z.number().int().min(44).max(400),
  height: z.number().int().min(44).max(400),
  rotationDeg: z.number().int().min(-360).max(360),
  shape: TableShapeSchema,
});

export const AdminFloorLayoutSaveSchema = z.object({
  canvasWidth: z.number().int().min(480).max(2000),
  canvasHeight: z.number().int().min(320).max(1400),
  fixtures: z.array(FloorFixtureSchema),
  blueprintUrl: z.string().trim().max(2_400_000).nullable().optional(),
  panorama360Url: z.string().trim().max(2_400_000).nullable().optional(),
  tables: z.array(AdminFloorLayoutTableItemSchema),
});
export type AdminFloorLayoutSave = z.infer<typeof AdminFloorLayoutSaveSchema>;

export const SaveFloor360CalibrationSchema = z.object({
  panorama360Url: z.string().trim().max(2_400_000).nullable().optional(),
  panoramaSpots: z.array(PanoramaSpotSchema).optional(),
  pins: z.array(
    z.object({
      tableId: z.string().min(1),
      panoYaw: z.number().min(-180).max(180).nullable(),
      panoPitch: z.number().min(-85).max(85).nullable(),
      panoSpotId: z.string().nullable().optional(),
    }),
  ),
});
export type SaveFloor360Calibration = z.infer<typeof SaveFloor360CalibrationSchema>;

export const AdminZoneViewSchema = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  floorId: z.string().nullable().default(null),
  sortOrder: z.number().int(),
});
export type AdminZoneView = z.infer<typeof AdminZoneViewSchema>;

export const AdminZoneInputSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]+$/, 'Zone key must be lowercase alphanumeric/hyphen')
    .min(2)
    .max(40),
  name: z.string().trim().min(2).max(80),
  floorId: z.string().min(1).nullable().optional(),
  sortOrder: z.number().int().min(0).max(999).default(10),
});
export type AdminZoneInput = z.infer<typeof AdminZoneInputSchema>;

export const AdminTableViewSchema = z.object({
  id: z.string(),
  tableNumber: z.number().int(),
  label: z.string().nullable().default(null),
  minSeats: z.number().int().default(1),
  seats: z.number().int(),
  floorId: z.string().nullable().default(null),
  floorName: z.string().default(''),
  zoneId: z.string(),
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
  isActive: z.boolean(),
});
export type AdminTableView = z.infer<typeof AdminTableViewSchema>;

export const AdminTableInputSchema = z.object({
  tableNumber: z.number().int().min(1).max(999),
  label: z.string().trim().max(40).nullable().optional(),
  minSeats: z.number().int().min(1).max(30).default(1),
  seats: z.number().int().min(1).max(30),
  floorId: z.string().min(1).nullable().optional(),
  zoneId: z.string().min(1),
  shape: TableShapeSchema.default('RECTANGLE'),
  posX: z.number().int().min(0).max(2000).default(40),
  posY: z.number().int().min(0).max(1400).default(40),
  width: z.number().int().min(44).max(400).default(124),
  height: z.number().int().min(44).max(400).default(84),
  rotationDeg: z.number().int().min(-360).max(360).default(0),
  panoYaw: z.number().min(-180).max(180).nullable().optional(),
  panoPitch: z.number().min(-85).max(85).nullable().optional(),
  panoSpotId: z.string().nullable().optional(),
  viewPhotoUrl: z.string().trim().max(350_000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type AdminTableInput = z.infer<typeof AdminTableInputSchema>;

export const AdminCombinableGroupViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  floorId: z.string().nullable().default(null),
  tableIds: z.array(z.string()),
  tableNumbers: z.array(z.number().int()),
  minSeats: z.number().int(),
  maxSeats: z.number().int(),
  isActive: z.boolean(),
});
export type AdminCombinableGroupView = z.infer<typeof AdminCombinableGroupViewSchema>;

export const AdminCombinableGroupInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  floorId: z.string().min(1).nullable().optional(),
  tableIds: z.array(z.string().min(1)).min(2).max(8),
  minSeats: z.number().int().min(1).max(40),
  maxSeats: z.number().int().min(2).max(40),
  isActive: z.boolean().default(true),
});
export type AdminCombinableGroupInput = z.infer<typeof AdminCombinableGroupInputSchema>;

export const AdminTablesResponseSchema = z.object({
  floors: z.array(AdminFloorViewSchema).default([]),
  zones: z.array(AdminZoneViewSchema),
  tables: z.array(AdminTableViewSchema),
  combinations: z.array(AdminCombinableGroupViewSchema).default([]),
});
export type AdminTablesResponse = z.infer<typeof AdminTablesResponseSchema>;

export const TableQrLinkResponseSchema = z.object({
  tableNumber: z.number().int(),
  path: z.string(),
  sig: z.string(),
});
export type TableQrLinkResponse = z.infer<typeof TableQrLinkResponseSchema>;

export const BulkQrTargetSchema = z.enum(['hub', 'menu']);
export type BulkQrTarget = z.infer<typeof BulkQrTargetSchema>;

export const BulkQrLinksRequestSchema = z.object({
  tableNumbers: z.array(z.number().int().min(1).max(999)).min(1).max(200),
  target: BulkQrTargetSchema.default('hub'),
});
export type BulkQrLinksRequest = z.infer<typeof BulkQrLinksRequestSchema>;

export const BulkQrLinkItemSchema = z.object({
  tableNumber: z.number().int(),
  sig: z.string(),
  path: z.string(),
});
export type BulkQrLinkItem = z.infer<typeof BulkQrLinkItemSchema>;

export const BulkQrLinksResponseSchema = z.object({
  items: z.array(BulkQrLinkItemSchema),
});
export type BulkQrLinksResponse = z.infer<typeof BulkQrLinksResponseSchema>;

/* ---------- Opening Hours & Special Days ---------- */

export const UpdateOpeningHoursRequestSchema = z.object({
  hours: z.array(OpeningHoursItemSchema).length(7),
});
export type UpdateOpeningHoursRequest = z.infer<typeof UpdateOpeningHoursRequestSchema>;

export const CreateSpecialDayRequestSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  label: z.string().trim().min(2).max(120),
  openTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  closeTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  isClosed: z.boolean().default(false),
});
export type CreateSpecialDayRequest = z.infer<typeof CreateSpecialDayRequestSchema>;

export const AdminSpecialDayViewSchema = z.object({
  id: z.string(),
  date: z.string(),
  label: z.string(),
  openTime: z.string().nullable(),
  closeTime: z.string().nullable(),
  isClosed: z.boolean(),
});
export type AdminSpecialDayView = z.infer<typeof AdminSpecialDayViewSchema>;

export const AdminHoursResponseSchema = z.object({
  hours: z.array(OpeningHoursItemSchema),
  specialDays: z.array(AdminSpecialDayViewSchema),
});
export type AdminHoursResponse = z.infer<typeof AdminHoursResponseSchema>;

/* ---------- Promos & Offers ---------- */

export const AdminPromoInputSchema = z.object({
  code: z.string().trim().min(2).max(40),
  description: z.string().trim().max(240).nullable().optional(),
  percentOff: z.number().int().min(1).max(100).nullable().optional(),
  amountOffMinor: z.number().int().positive().nullable().optional(),
  minOrderMinor: z.number().int().nonnegative().nullable().optional(),
  active: z.boolean().default(true),
});
export type AdminPromoInput = z.infer<typeof AdminPromoInputSchema>;

export const AdminPromoViewSchema = z.object({
  id: z.string(),
  code: z.string(),
  description: z.string().nullable(),
  percentOff: z.number().int().nullable(),
  amountOffMinor: z.number().int().nullable(),
  minOrderMinor: z.number().int().nullable(),
  active: z.boolean(),
});
export type AdminPromoView = z.infer<typeof AdminPromoViewSchema>;

export const AdminPromosResponseSchema = z.object({
  promos: z.array(AdminPromoViewSchema),
});
export type AdminPromosResponse = z.infer<typeof AdminPromosResponseSchema>;

export const AdminOfferInputSchema = z.object({
  type: OfferTypeSchema,
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().min(4).max(400),
  meta: z.string().trim().max(160).nullable().optional(),
  promoCode: z.string().trim().max(40).nullable().optional(),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  eventTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).default(10),
});
export type AdminOfferInput = z.infer<typeof AdminOfferInputSchema>;

export const AdminOfferViewSchema = z.object({
  id: z.string(),
  slug: z.string(),
  type: OfferTypeSchema,
  title: z.string(),
  description: z.string(),
  meta: z.string().nullable(),
  promoCode: z.string().nullable(),
  eventDate: z.string().nullable(),
  eventTime: z.string().nullable(),
  active: z.boolean(),
  sortOrder: z.number().int(),
});
export type AdminOfferView = z.infer<typeof AdminOfferViewSchema>;

export const AdminOffersResponseSchema = z.object({
  offers: z.array(AdminOfferViewSchema),
});
export type AdminOffersResponse = z.infer<typeof AdminOffersResponseSchema>;

/* ---------- Staff CRUD ---------- */

export const AdminStaffViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: StaffRoleSchema,
  permissions: z.array(StaffPermissionSchema).default([]),
  hasCustomPermissions: z.boolean().default(false),
  active: z.boolean(),
  lastLoginAt: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminStaffView = z.infer<typeof AdminStaffViewSchema>;

export const CreateStaffRequestSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  role: StaffRoleSchema,
  password: z.string().min(8).max(100),
  pin: z.string().trim().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits'),
  permissions: z.array(StaffPermissionSchema).optional(),
  hasCustomPermissions: z.boolean().optional(),
  active: z.boolean().default(true),
});
export type CreateStaffRequest = z.infer<typeof CreateStaffRequestSchema>;

export const UpdateStaffRequestSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().max(160).optional(),
  role: StaffRoleSchema.optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).max(100).optional(),
  pin: z.string().trim().regex(/^\d{4,8}$/, 'PIN must be 4 to 8 digits').optional(),
  permissions: z.array(StaffPermissionSchema).optional(),
  hasCustomPermissions: z.boolean().optional(),
});
export type UpdateStaffRequest = z.infer<typeof UpdateStaffRequestSchema>;

export const AdminStaffListResponseSchema = z.object({
  staff: z.array(AdminStaffViewSchema),
});
export type AdminStaffListResponse = z.infer<typeof AdminStaffListResponseSchema>;

/* ---------- Admin Settings & Feature Flags ---------- */

export const AdminSettingsResponseSchema = z.object({
  name: z.string(),
  tagline: z.string(),
  addressLine1: z.string(),
  cityPostcode: z.string(),
  country: z.string(),
  phone: z.string(),
  email: z.string(),
  vatNumber: z.string().nullable(),
  currency: z.string(),
  currencySymbol: z.string(),
  vatRateBp: z.number().int(),
  pricesIncludeVat: z.boolean(),
  bookingMinutes: z.number().int(),
  bookingSlotIntervalMin: z.number().int(),
  bookingCutoffMin: z.number().int(),
  noShowGraceMin: z.number().int(),
  autoAcceptOnlineOrders: z.boolean(),
  requireTableCleaning: z.boolean(),
  allowGuestTablePick: z.boolean().default(true),
  kdsWarnMinutes: z.number().int(),
  kdsLateMinutes: z.number().int(),
  kdsCompletedHideMinutes: z.number().int().default(10),
  displayFadeMinutes: z.number().int(),
  retentionDays: z.number().int(),
  timezone: z.string(),
  themeTokens: ThemeTokensSchema,
  featureFlags: FeatureFlagsSchema,
  guestHubConfig: GuestHubConfigSchema.default({}),
  printConfig: PrintConfigSchema.default({}),
  siteConfig: SiteConfigSchema.default({}),
  qrOrderGuardConfig: QrOrderGuardConfigSchema.default({}),
  socialLinks: SocialLinksSchema.default({}),
});
export type AdminSettingsResponse = z.infer<typeof AdminSettingsResponseSchema>;

export const UpdateAdminSettingsRequestSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  tagline: z.string().trim().min(1).max(200).optional(),
  addressLine1: z.string().trim().min(1).max(160).optional(),
  cityPostcode: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().min(5).max(40).optional(),
  email: z.string().trim().email().max(160).optional(),
  vatNumber: z.string().trim().max(40).nullable().optional(),
  vatRateBp: z.number().int().min(0).max(5000).optional(),
  bookingMinutes: z.number().int().min(30).max(360).optional(),
  bookingCutoffMin: z.number().int().min(0).max(1440).optional(),
  noShowGraceMin: z.number().int().min(5).max(120).optional(),
  autoAcceptOnlineOrders: z.boolean().optional(),
  requireTableCleaning: z.boolean().optional(),
  allowGuestTablePick: z.boolean().optional(),
  kdsWarnMinutes: z.number().int().min(1).max(120).optional(),
  kdsLateMinutes: z.number().int().min(2).max(180).optional(),
  kdsCompletedHideMinutes: z.number().int().min(1).max(240).optional(),
  displayFadeMinutes: z.number().int().min(1).max(60).optional(),
  retentionDays: z.number().int().min(30).max(3650).optional(),
  themeTokens: ThemeTokensSchema.optional(),
  featureFlags: FeatureFlagsSchema.optional(),
  guestHubConfig: GuestHubConfigSchema.optional(),
  printConfig: PrintConfigSchema.optional(),
  siteConfig: SiteConfigSchema.optional(),
  qrOrderGuardConfig: QrOrderGuardConfigSchema.optional(),
  socialLinks: SocialLinksSchema.optional(),
});
export type UpdateAdminSettingsRequest = z.infer<typeof UpdateAdminSettingsRequestSchema>;

/* ---------- Reports & Audit Log ---------- */

export const ReportPeriodSchema = z.enum(['daily', 'weekly', 'monthly', 'custom']);
export type ReportPeriod = z.infer<typeof ReportPeriodSchema>;

export const ReportDayBreakdownSchema = z.object({
  date: z.string(),
  ordersCount: z.number().int(),
  paidOrdersCount: z.number().int(),
  revenueMinor: z.number().int(),
  vatMinor: z.number().int(),
  netMinor: z.number().int().default(0),
  discountsMinor: z.number().int().default(0),
});
export type ReportDayBreakdown = z.infer<typeof ReportDayBreakdownSchema>;

export const ReportTopDishSchema = z.object({
  name: z.string(),
  qty: z.number().int(),
  revenueMinor: z.number().int(),
});
export type ReportTopDish = z.infer<typeof ReportTopDishSchema>;

export const ReportChannelBreakdownSchema = z.object({
  type: z.enum(['DINE_IN', 'TAKEAWAY', 'COLLECTION', 'DELIVERY']),
  ordersCount: z.number().int(),
  revenueMinor: z.number().int(),
});
export type ReportChannelBreakdown = z.infer<typeof ReportChannelBreakdownSchema>;

export const ReportSourceBreakdownSchema = z.object({
  source: z.enum(['TILL', 'QR', 'ONLINE']),
  ordersCount: z.number().int(),
  revenueMinor: z.number().int(),
});
export type ReportSourceBreakdown = z.infer<typeof ReportSourceBreakdownSchema>;

export const ReportCategoryBreakdownSchema = z.object({
  name: z.string(),
  qty: z.number().int(),
  revenueMinor: z.number().int(),
});
export type ReportCategoryBreakdown = z.infer<typeof ReportCategoryBreakdownSchema>;

export const ReportStaffBreakdownSchema = z.object({
  staffId: z.string(),
  name: z.string(),
  role: z.string(),
  ordersCount: z.number().int(),
  revenueMinor: z.number().int(),
  voidedCount: z.number().int(),
});
export type ReportStaffBreakdown = z.infer<typeof ReportStaffBreakdownSchema>;

export const ReportHourlyBreakdownSchema = z.object({
  hour: z.number().int().min(0).max(23),
  label: z.string(),
  ordersCount: z.number().int(),
  revenueMinor: z.number().int(),
});
export type ReportHourlyBreakdown = z.infer<typeof ReportHourlyBreakdownSchema>;

export const ReportPreviousPeriodSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  revenueMinor: z.number().int(),
  paidOrdersCount: z.number().int(),
  averageOrderMinor: z.number().int(),
  revenueDeltaPct: z.number().nullable(),
  ordersDeltaPct: z.number().nullable(),
});
export type ReportPreviousPeriod = z.infer<typeof ReportPreviousPeriodSchema>;

export const AdminReportResponseSchema = z.object({
  period: ReportPeriodSchema,
  startDate: z.string(),
  endDate: z.string(),
  restaurantName: z.string().default(''),
  vatNumber: z.string().nullable().default(null),
  timezone: z.string().default('Europe/London'),
  currencySymbol: z.string(),
  grossSalesMinor: z.number().int().default(0),
  discountsMinor: z.number().int().default(0),
  serviceChargeMinor: z.number().int().default(0),
  netSalesMinor: z.number().int().default(0),
  revenueMinor: z.number().int(),
  vatMinor: z.number().int(),
  refundsMinor: z.number().int().default(0),
  refundsCount: z.number().int().default(0),
  voidedCount: z.number().int().default(0),
  voidedMinor: z.number().int().default(0),
  ordersCount: z.number().int(),
  paidOrdersCount: z.number().int(),
  unpaidOrdersCount: z.number().int(),
  unpaidMinor: z.number().int(),
  cashMinor: z.number().int(),
  cardMinor: z.number().int(),
  qrPayMinor: z.number().int().default(0),
  splitMinor: z.number().int(),
  stripeMinor: z.number().int(),
  averageOrderMinor: z.number().int(),
  visitsCount: z.number().int(),
  averageVisitDurationMin: z.number().int(),
  previousPeriod: ReportPreviousPeriodSchema.nullable().default(null),
  days: z.array(ReportDayBreakdownSchema),
  topDishes: z.array(ReportTopDishSchema),
  channels: z.array(ReportChannelBreakdownSchema).default([]),
  sources: z.array(ReportSourceBreakdownSchema).default([]),
  categories: z.array(ReportCategoryBreakdownSchema).default([]),
  staffSales: z.array(ReportStaffBreakdownSchema).default([]),
  hourlyBreakdown: z.array(ReportHourlyBreakdownSchema).default([]),
});
export type AdminReportResponse = z.infer<typeof AdminReportResponseSchema>;

export const AuditLogItemSchema = z.object({
  id: z.string(),
  action: z.string(),
  actorEmail: z.string().nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  ip: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});
export type AuditLogItem = z.infer<typeof AuditLogItemSchema>;

export const AdminAuditLogResponseSchema = z.object({
  logs: z.array(AuditLogItemSchema),
  total: z.number().int(),
});
export type AdminAuditLogResponse = z.infer<typeof AdminAuditLogResponseSchema>;

/* ---------- Media Storage Uploads (S3-compatible) ---------- */

export const MediaFolderSchema = z.enum([
  'dishes',
  'floors',
  'panoramas',
  'hub',
  'brand',
  'videos',
]);
export type MediaFolder = z.infer<typeof MediaFolderSchema>;

export const MediaUploadResponseSchema = z.object({
  url: z.string().url(),
  key: z.string(),
  contentType: z.string(),
  sizeBytes: z.number().int().positive(),
  folder: MediaFolderSchema,
});
export type MediaUploadResponse = z.infer<typeof MediaUploadResponseSchema>;

export const MediaStorageStatusResponseSchema = z.object({
  configured: z.boolean(),
  provider: z.enum(['s3', 'inline']),
  maxDishBytes: z.number().int(),
  maxPanoramaBytes: z.number().int(),
});
export type MediaStorageStatusResponse = z.infer<typeof MediaStorageStatusResponseSchema>;

export const MediaLibraryItemSchema = z.object({
  url: z.string().min(1),
  key: z.string(),
  folder: z.string(),
  label: z.string(),
  sizeBytes: z.number().int().nullable(),
  lastModified: z.string().nullable(),
  source: z.enum(['s3', 'site']),
});
export type MediaLibraryItem = z.infer<typeof MediaLibraryItemSchema>;

export const MediaLibraryResponseSchema = z.object({
  items: z.array(MediaLibraryItemSchema),
  provider: z.enum(['s3', 'inline']),
});
export type MediaLibraryResponse = z.infer<typeof MediaLibraryResponseSchema>;
