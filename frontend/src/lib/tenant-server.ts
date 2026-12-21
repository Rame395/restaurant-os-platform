import { headers } from 'next/headers';
import {
  PublicSettingsResponseSchema,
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
    kds: true,
    hallScreen: true,
    onlineOrdering: true,
    reservations: true,
    stripe: false,
    threeHero: false,
  },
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
