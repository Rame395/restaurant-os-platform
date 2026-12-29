import { headers } from 'next/headers';
import {
  OffersListResponseSchema,
  PublicMenuResponseSchema,
  PublicSettingsResponseSchema,
  QrGuardPublicSchema,
  SiteConfigSchema,
  type OffersListResponse,
  type PublicMenuResponse,
  type PublicSettingsResponse,
} from '@shabankyo/shared';
import { apiFetch } from './api-client';

export const DEFAULT_PUBLIC_SETTINGS: PublicSettingsResponse = {
  tenantSlug: 'shabankyo',
  name: 'Shabankyo',
  tagline: 'A taste of Japan, Thailand and China',
  addressLine1: '[Street address]',
  cityPostcode: '[Town / City], [Postcode]',
  country: 'United Kingdom',
  phone: '01632 960 123',
  email: 'hello@yourdomain.co.uk',
  currency: 'GBP',
  currencySymbol: '£',
  vatRateBp: 2000,
  pricesIncludeVat: true,
  bookingMinutes: 120,
  timezone: 'Europe/London',
  supportedLocales: ['en', 'ja', 'zh', 'th'],
  themeTokens: {
    canvas: '#F9F6F0',
    linen: '#F1ECE1',
    white: '#FFFFFF',
    crimson: '#9E1B1B',
    crimsonDark: '#7F1515',
    ink: '#1A1918',
    stone: '#66615A',
    line: '#DDD6C9',
    ok: '#2E6F40',
    reserved: '#B4690E',
    occupied: '#9E1B1B',
    ready: '#1D4ED8',
  },
  featureFlags: {
    publicSite: true,
    kds: true,
    waiterPad: true,
    printStation: true,
    hallScreen: true,
    onlineOrdering: true,
    reservations: true,
    offers: true,
    story: true,
    stripe: false,
    threeHero: false,
    floor360: true,
    guestHub: true,
    serviceCalls: true,
  },
  siteConfig: SiteConfigSchema.parse({}),
  qrGuardPublic: QrGuardPublicSchema.parse({}),
  openingHours: [],
  socialLinks: {},
};

export async function getForwardedTenantHost(): Promise<string | undefined> {
  const hdrs = await headers();
  return hdrs.get('x-forwarded-host') ?? hdrs.get('host') ?? undefined;
}

export async function fetchServerPublicSettings(): Promise<PublicSettingsResponse> {
  try {
    const tenantHost = await getForwardedTenantHost();
    return await apiFetch('/api/v1/settings/public', {
      schema: PublicSettingsResponseSchema,
      tenantHost,
    });
  } catch {
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

export async function fetchServerPublicMenu(): Promise<PublicMenuResponse> {
  try {
    const tenantHost = await getForwardedTenantHost();
    return await apiFetch('/api/v1/menu', {
      schema: PublicMenuResponseSchema,
      tenantHost,
    });
  } catch {
    return {
      categories: [],
      stats: { dishCount: 0, tableCount: 0, availableTablesTonight: 0 },
      tables: [],
    };
  }
}

export async function fetchServerPublicOffers(): Promise<OffersListResponse> {
  try {
    const tenantHost = await getForwardedTenantHost();
    return await apiFetch('/api/v1/offers', {
      schema: OffersListResponseSchema,
      tenantHost,
    });
  } catch {
    return { offers: [] };
  }
}
