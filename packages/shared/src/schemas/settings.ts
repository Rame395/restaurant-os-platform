import { z } from 'zod';
import { PrepStationSchema } from '../enums.js';

export const ThemeTokensSchema = z.object({
  canvas: z.string(),
  linen: z.string(),
  white: z.string(),
  crimson: z.string(),
  crimsonDark: z.string(),
  ink: z.string(),
  stone: z.string(),
  line: z.string(),
  ok: z.string(),
  reserved: z.string(),
  occupied: z.string(),
  ready: z.string(),
});
export type ThemeTokens = z.infer<typeof ThemeTokensSchema>;

export const OpeningHoursItemSchema = z.object({
  weekday: z.number().int().min(0).max(6),
  openTime: z.string(),
  closeTime: z.string(),
  isClosed: z.boolean(),
});
export type OpeningHoursItem = z.infer<typeof OpeningHoursItemSchema>;

export const GuestHubWifiSecuritySchema = z.enum(['WPA', 'WEP', 'nopass']);
export type GuestHubWifiSecurity = z.infer<typeof GuestHubWifiSecuritySchema>;

export const GuestHubConfigSchema = z.object({
  wifiSsid: z.string().trim().max(64).default(''),
  wifiPassword: z.string().max(128).default(''),
  wifiSecurity: GuestHubWifiSecuritySchema.default('WPA'),
  loyaltyEnabled: z.boolean().default(true),
  stampsTarget: z.number().int().min(2).max(20).default(8),
  rewardTitle: z.string().trim().min(2).max(120).default('Free Starter or Soft Drink'),
  rewardDiscountMinor: z.number().int().min(0).max(50000).default(500),
  heroImageUrl: z.string().max(350000).nullable().default(null),
  googleReviewUrl: z.string().trim().max(500).nullable().default(null),
  enableSudoku: z.boolean().default(true),
  enableSuggestionBox: z.boolean().default(true),
});
export type GuestHubConfig = z.infer<typeof GuestHubConfigSchema>;

export const PrintPaperWidthSchema = z.enum(['58', '80']);
export type PrintPaperWidth = z.infer<typeof PrintPaperWidthSchema>;

export const PrintConfigSchema = z.object({
  autoPrintKotOnOrder: z.boolean().default(true),
  autoPrintOnlineOrders: z.boolean().default(true),
  splitKotAndBot: z.boolean().default(true),
  barStations: z.array(PrepStationSchema).default(['COLD']),
  paperWidthMm: PrintPaperWidthSchema.default('80'),
  kotCopies: z.number().int().min(1).max(3).default(1),
  showPricesOnKot: z.boolean().default(false),
  kitchenHeaderNote: z.string().trim().max(120).default(''),
  qrPayEnabled: z.boolean().default(true),
  qrPayLabel: z.string().trim().max(80).default('Scan to Pay (Fonepay / eSewa / QR)'),
  qrPayImageUrl: z.string().max(350000).nullable().default(null),
});
export type PrintConfig = z.infer<typeof PrintConfigSchema>;

export const FeatureFlagsSchema = z.object({
  publicSite: z.boolean().default(true),
  kds: z.boolean(),
  waiterPad: z.boolean().default(true),
  printStation: z.boolean().default(true),
  hallScreen: z.boolean(),
  onlineOrdering: z.boolean(),
  reservations: z.boolean(),
  offers: z.boolean().default(true),
  story: z.boolean().default(true),
  stripe: z.boolean(),
  threeHero: z.boolean(),
  floor360: z.boolean().default(true),
  guestHub: z.boolean().default(true),
  serviceCalls: z.boolean().default(true),
});
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;
export type TenantModuleKey = keyof FeatureFlags;

export const TENANT_MODULE_META: Array<{
  key: TenantModuleKey;
  label: string;
  shortLabel: string;
  group: 'PUBLIC' | 'OPERATIONS';
  description: string;
}> = [
  {
    key: 'publicSite',
    label: 'Public Home Website',
    shortLabel: 'Website',
    group: 'PUBLIC',
    description: 'Home showcase page (/) — untick to route visitors straight to /menu',
  },
  {
    key: 'onlineOrdering',
    label: 'Online Ordering & Basket',
    shortLabel: 'Online Order',
    group: 'PUBLIC',
    description: 'Guest basket & checkout (untick for view-only menu)',
  },
  {
    key: 'reservations',
    label: 'Table Reservations',
    shortLabel: 'Bookings',
    group: 'PUBLIC',
    description: 'Interactive floor plan booking page (/reservations)',
  },
  {
    key: 'floor360',
    label: '360° Room Panorama',
    shortLabel: '360° Room',
    group: 'PUBLIC',
    description: 'Interactive 360° restaurant tour inside table booking',
  },
  {
    key: 'offers',
    label: 'Offers & Events',
    shortLabel: 'Offers',
    group: 'PUBLIC',
    description: 'Promo codes and special events page (/offers)',
  },
  {
    key: 'story',
    label: 'Our Story Page',
    shortLabel: 'Story',
    group: 'PUBLIC',
    description: 'Brand story page (/story) and home story section',
  },
  {
    key: 'guestHub',
    label: 'Guest Hub & Loyalty',
    shortLabel: 'Guest Hub',
    group: 'PUBLIC',
    description: 'Table QR hub (/hub) with Wi-Fi, stamp card & Sudoku',
  },
  {
    key: 'serviceCalls',
    label: 'Call Staff Bell',
    shortLabel: 'Call Bell',
    group: 'PUBLIC',
    description: 'Guest "Call Staff / Ask for Bill" alerts on /hub & /menu',
  },
  {
    key: 'threeHero',
    label: '3D Hero Canvas',
    shortLabel: '3D Hero',
    group: 'PUBLIC',
    description: 'Lazy-loaded WebGL artwork on public home hero',
  },
  {
    key: 'kds',
    label: 'Kitchen Display (KDS)',
    shortLabel: 'KDS',
    group: 'OPERATIONS',
    description: 'Live kitchen order screen (/kitchen) with prep timers',
  },
  {
    key: 'waiterPad',
    label: 'Waiter Table Pad',
    shortLabel: 'Waiter Pad',
    group: 'OPERATIONS',
    description: 'Mobile waiter ordering screen (/waiter)',
  },
  {
    key: 'printStation',
    label: 'Print Station (KOT/BOT)',
    shortLabel: 'Print Station',
    group: 'OPERATIONS',
    description: 'Browser/RawBT KOT & BOT printer queue (/print-station)',
  },
  {
    key: 'hallScreen',
    label: 'Hall Collection TV',
    shortLabel: 'Hall TV',
    group: 'OPERATIONS',
    description: 'Airport-style order status board (/display)',
  },
  {
    key: 'stripe',
    label: 'Stripe Online Pay',
    shortLabel: 'Stripe',
    group: 'OPERATIONS',
    description: 'Online card payments via Stripe Checkout / Terminal',
  },
];

export const PLATFORM_PLAN_PRESETS: Record<
  'STARTER' | 'PRO' | 'ENTERPRISE',
  FeatureFlags
> = {
  STARTER: {
    publicSite: true,
    onlineOrdering: false,
    reservations: true,
    floor360: false,
    offers: true,
    story: true,
    guestHub: false,
    serviceCalls: false,
    threeHero: false,
    kds: true,
    waiterPad: true,
    printStation: true,
    hallScreen: false,
    stripe: false,
  },
  PRO: {
    publicSite: true,
    onlineOrdering: true,
    reservations: true,
    floor360: true,
    offers: true,
    story: true,
    guestHub: true,
    serviceCalls: true,
    threeHero: true,
    kds: true,
    waiterPad: true,
    printStation: true,
    hallScreen: true,
    stripe: false,
  },
  ENTERPRISE: {
    publicSite: true,
    onlineOrdering: true,
    reservations: true,
    floor360: true,
    offers: true,
    story: true,
    guestHub: true,
    serviceCalls: true,
    threeHero: true,
    kds: true,
    waiterPad: true,
    printStation: true,
    hallScreen: true,
    stripe: true,
  },
};

export const PublicSettingsResponseSchema = z.object({
  tenantSlug: z.string(),
  name: z.string(),
  tagline: z.string(),
  addressLine1: z.string(),
  cityPostcode: z.string(),
  country: z.string(),
  phone: z.string(),
  email: z.string(),
  vatNumber: z.string().nullable().optional(),
  requireTableCleaning: z.boolean().optional(),
  allowGuestTablePick: z.boolean().optional(),
  currency: z.string(),
  currencySymbol: z.string(),
  vatRateBp: z.number().int(),
  pricesIncludeVat: z.boolean(),
  bookingMinutes: z.number().int(),
  timezone: z.string(),
  supportedLocales: z.array(z.string()),
  themeTokens: ThemeTokensSchema,
  featureFlags: FeatureFlagsSchema,
  openingHours: z.array(OpeningHoursItemSchema),
  qrPayEnabled: z.boolean().optional(),
  qrPayLabel: z.string().nullable().optional(),
  qrPayImageUrl: z.string().nullable().optional(),
  socialLinks: z.object({
    instagram: z.string().nullable().optional(),
    facebook: z.string().nullable().optional(),
    tiktok: z.string().nullable().optional(),
  }),
});
export type PublicSettingsResponse = z.infer<typeof PublicSettingsResponseSchema>;
