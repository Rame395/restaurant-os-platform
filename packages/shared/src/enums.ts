import { z } from 'zod';

export const StaffRoleSchema = z.enum(['OWNER', 'MANAGER', 'WAITER', 'KITCHEN', 'CASHIER']);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

export const StaffPermissionSchema = z.enum([
  'POS_TILL',
  'WAITER_PAD',
  'KITCHEN_KDS',
  'PRINT_STATION',
  'FLOOR_BOOKINGS',
  'SALES_XREAD',
  'ADMIN_MENU',
  'ADMIN_TABLES_HOURS',
  'ADMIN_PROMOS_OFFERS',
  'ADMIN_REPORTS_FEEDBACK',
  'ADMIN_STAFF',
  'ADMIN_SETTINGS',
]);
export type StaffPermission = z.infer<typeof StaffPermissionSchema>;
export const ALL_STAFF_PERMISSIONS: readonly StaffPermission[] = StaffPermissionSchema.options;

export const STAFF_PERMISSION_META: ReadonlyArray<{
  key: StaffPermission;
  label: string;
  group: 'Operations' | 'Admin';
}> = [
  { key: 'POS_TILL', label: 'POS Till', group: 'Operations' },
  { key: 'WAITER_PAD', label: 'Waiter Pad', group: 'Operations' },
  { key: 'KITCHEN_KDS', label: 'Kitchen (KDS)', group: 'Operations' },
  { key: 'PRINT_STATION', label: 'Print Station', group: 'Operations' },
  { key: 'FLOOR_BOOKINGS', label: 'Floor & Bookings', group: 'Operations' },
  { key: 'SALES_XREAD', label: 'Sales & X-Read', group: 'Operations' },
  { key: 'ADMIN_MENU', label: 'Menu & 86', group: 'Admin' },
  { key: 'ADMIN_TABLES_HOURS', label: 'Floors & Hours', group: 'Admin' },
  { key: 'ADMIN_PROMOS_OFFERS', label: 'Promos & Offers', group: 'Admin' },
  { key: 'ADMIN_REPORTS_FEEDBACK', label: 'Reports & Feedback', group: 'Admin' },
  { key: 'ADMIN_STAFF', label: 'Staff & PINs', group: 'Admin' },
  { key: 'ADMIN_SETTINGS', label: 'Settings & QR', group: 'Admin' },
];

export const ROLE_DEFAULT_PERMISSIONS: Record<StaffRole, readonly StaffPermission[]> = {
  OWNER: ALL_STAFF_PERMISSIONS,
  MANAGER: ALL_STAFF_PERMISSIONS,
  CASHIER: ['POS_TILL', 'WAITER_PAD', 'PRINT_STATION', 'FLOOR_BOOKINGS', 'SALES_XREAD'],
  WAITER: ['POS_TILL', 'WAITER_PAD', 'PRINT_STATION', 'FLOOR_BOOKINGS'],
  KITCHEN: ['KITCHEN_KDS', 'PRINT_STATION'],
};

const PERM_SET = new Set<string>(ALL_STAFF_PERMISSIONS);

export function resolveEffectivePermissions(
  role: StaffRole,
  storedPermissions?: readonly string[] | null,
  hasCustomPermissions = false,
): StaffPermission[] {
  if (role === 'OWNER') {
    return [...ALL_STAFF_PERMISSIONS];
  }
  if (hasCustomPermissions) {
    return (storedPermissions ?? []).filter((p): p is StaffPermission => PERM_SET.has(p));
  }
  return [...ROLE_DEFAULT_PERMISSIONS[role]];
}

export function hasAnyAdminPermission(permissions: readonly StaffPermission[]): boolean {
  return permissions.some((p) => p.startsWith('ADMIN_'));
}

export function getDefaultLandingRoute(permissions: readonly StaffPermission[]): string {
  if (permissions.includes('POS_TILL')) return '/pos';
  if (permissions.includes('WAITER_PAD')) return '/waiter';
  if (permissions.includes('KITCHEN_KDS')) return '/kitchen';
  if (permissions.includes('FLOOR_BOOKINGS')) return '/floor';
  if (permissions.includes('PRINT_STATION')) return '/print-station';
  if (permissions.includes('SALES_XREAD')) return '/sales';
  if (hasAnyAdminPermission(permissions)) return '/admin';
  return '/pos';
}

export const OrderTypeSchema = z.enum(['DINE_IN', 'TAKEAWAY', 'COLLECTION', 'DELIVERY']);
export type OrderType = z.infer<typeof OrderTypeSchema>;

export const OrderSourceSchema = z.enum(['TILL', 'ONLINE', 'QR']);
export type OrderSource = z.infer<typeof OrderSourceSchema>;

export const OrderStatusSchema = z.enum([
  'RECEIVED',
  'PREPARING',
  'READY',
  'SERVED',
  'COLLECTED',
  'COMPLETED',
  'CANCELLED',
  'VOIDED',
]);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const OrderLineStatusSchema = z.enum([
  'RECEIVED',
  'PREPARING',
  'READY',
  'SERVED',
  'CANCELLED',
]);
export type OrderLineStatus = z.infer<typeof OrderLineStatusSchema>;

export const PaymentMethodSchema = z.enum(['CASH', 'CARD', 'QR_PAY', 'SPLIT', 'STRIPE']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const PaymentStatusSchema = z.enum([
  'PENDING',
  'SUCCEEDED',
  'FAILED',
  'REFUNDED',
  'VOIDED',
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const ReservationStatusSchema = z.enum([
  'CONFIRMED',
  'SEATED',
  'COMPLETED',
  'CANCELLED',
  'NO_SHOW',
]);
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;

export const WaitlistStatusSchema = z.enum([
  'WAITING',
  'OFFERED',
  'CLAIMED',
  'EXPIRED',
  'CANCELLED',
]);
export type WaitlistStatus = z.infer<typeof WaitlistStatusSchema>;

export const TableStatusSchema = z.enum(['AVAILABLE', 'RESERVED', 'OCCUPIED', 'NEEDS_CLEANING']);
export type TableStatus = z.infer<typeof TableStatusSchema>;

export const TableShapeSchema = z.enum(['RECTANGLE', 'SQUARE', 'ROUND', 'BOOTH', 'BAR']);
export type TableShape = z.infer<typeof TableShapeSchema>;

export const FloorFixtureTypeSchema = z.enum([
  'WINDOW',
  'BAR',
  'ENTRANCE',
  'KITCHEN',
  'STAIRS',
  'STAGE',
  'WALL',
  'PATIO',
]);
export type FloorFixtureType = z.infer<typeof FloorFixtureTypeSchema>;

export const OfferTypeSchema = z.enum(['FOOD', 'EVENT', 'PROMO']);
export type OfferType = z.infer<typeof OfferTypeSchema>;

export const PrepStationSchema = z.enum(['WOK', 'FRYER', 'COLD', 'GRILL', 'DESSERT', 'PASS']);
export type PrepStation = z.infer<typeof PrepStationSchema>;

/** 14 UK mandatory declarable allergens (Natasha's Law / Food Information Regulations). */
export const AllergenSchema = z.enum([
  'CELERY',
  'GLUTEN',
  'CRUSTACEANS',
  'EGGS',
  'FISH',
  'LUPIN',
  'MILK',
  'MOLLUSCS',
  'MUSTARD',
  'NUTS',
  'PEANUTS',
  'SESAME',
  'SOYA',
  'SULPHITES',
]);
export type Allergen = z.infer<typeof AllergenSchema>;
