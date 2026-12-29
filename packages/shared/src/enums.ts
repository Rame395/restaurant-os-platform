import { z } from 'zod';

export const StaffRoleSchema = z.enum(['OWNER', 'MANAGER', 'WAITER', 'KITCHEN', 'CASHIER']);
export type StaffRole = z.infer<typeof StaffRoleSchema>;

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
