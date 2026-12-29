import { z } from 'zod';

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

export const FeatureFlagsSchema = z.object({
  kds: z.boolean(),
  hallScreen: z.boolean(),
  onlineOrdering: z.boolean(),
  reservations: z.boolean(),
  stripe: z.boolean(),
  threeHero: z.boolean(),
  floor360: z.boolean().default(true),
  guestHub: z.boolean().default(true),
});
export type FeatureFlags = z.infer<typeof FeatureFlagsSchema>;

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
  socialLinks: z.object({
    instagram: z.string().nullable().optional(),
    facebook: z.string().nullable().optional(),
    tiktok: z.string().nullable().optional(),
  }),
});
export type PublicSettingsResponse = z.infer<typeof PublicSettingsResponseSchema>;
