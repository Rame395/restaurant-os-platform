import {
  FeatureFlagsSchema,
  PublicSettingsResponseSchema,
  QrGuardPublicSchema,
  QrOrderGuardConfigSchema,
  SiteConfigSchema,
  ThemeTokensSchema,
  type PublicSettingsResponse,
} from '@shabankyo/shared';
import { NotFoundError } from '../lib/errors.js';
import type { RequestContext } from '../tenant/context.js';

export async function getPublicSettings(ctx: RequestContext): Promise<PublicSettingsResponse> {
  const [settings, flags, hours] = await Promise.all([
    ctx.db.settings.findUnique({ where: { id: 'default' } }),
    ctx.db.featureFlags.findUnique({ where: { id: 'default' } }),
    ctx.db.openingHours.findMany({ orderBy: { weekday: 'asc' } }),
  ]);

  if (!settings || !flags) {
    throw new NotFoundError('Tenant settings have not been seeded');
  }

  const themeTokens = ThemeTokensSchema.parse(settings.themeTokens);
  const featureFlags = FeatureFlagsSchema.parse({
    publicSite: flags.publicSite ?? true,
    kds: flags.kds,
    waiterPad: flags.waiterPad ?? true,
    printStation: flags.printStation ?? true,
    hallScreen: flags.hallScreen,
    onlineOrdering: flags.onlineOrdering,
    reservations: flags.reservations,
    offers: flags.offers ?? true,
    story: flags.story ?? true,
    stripe: flags.stripe,
    threeHero: flags.threeHero,
    floor360: flags.floor360 ?? true,
    guestHub: flags.guestHub ?? true,
    serviceCalls: flags.serviceCalls ?? true,
  });

  const siteConfig = SiteConfigSchema.parse(
    (settings as { siteConfig?: unknown }).siteConfig ?? {},
  );
  const qrGuard = QrOrderGuardConfigSchema.parse(
    (settings as { qrOrderGuardConfig?: unknown }).qrOrderGuardConfig ?? {},
  );
  const qrGuardPublic = QrGuardPublicSchema.parse({
    geoMode: qrGuard.geoMode,
    qrRadiusMeters: qrGuard.qrRadiusMeters,
    deliveryRadiusKm: qrGuard.deliveryRadiusKm,
    hasVenueLocation: qrGuard.latitude != null && qrGuard.longitude != null,
    requireSeatedTableForQr: qrGuard.requireSeatedTableForQr,
    requireDailyTableCode: qrGuard.requireDailyTableCode,
  });
  const socialLinksRaw = (settings.socialLinks ?? {}) as Record<string, unknown>;
  const printCfgRaw = ((settings as { printConfig?: unknown }).printConfig ?? {}) as Record<
    string,
    unknown
  >;
  const qrPayEnabled = printCfgRaw.qrPayEnabled !== false;
  const qrPayLabel =
    typeof printCfgRaw.qrPayLabel === 'string' && printCfgRaw.qrPayLabel.trim()
      ? printCfgRaw.qrPayLabel.trim()
      : 'Scan to Pay (Fonepay / eSewa / QR)';
  const qrPayImageUrl =
    typeof printCfgRaw.qrPayImageUrl === 'string' && printCfgRaw.qrPayImageUrl.trim()
      ? printCfgRaw.qrPayImageUrl.trim()
      : null;

  return PublicSettingsResponseSchema.parse({
    tenantSlug: ctx.tenant.slug,
    name: settings.name,
    tagline: settings.tagline,
    addressLine1: settings.addressLine1,
    cityPostcode: settings.cityPostcode,
    country: settings.country,
    phone: settings.phone,
    email: settings.email,
    vatNumber: settings.vatNumber,
    requireTableCleaning: settings.requireTableCleaning,
    allowGuestTablePick: settings.allowGuestTablePick ?? true,
    currency: settings.currency,
    currencySymbol: settings.currencySymbol,
    vatRateBp: settings.vatRateBp,
    pricesIncludeVat: settings.pricesIncludeVat,
    bookingMinutes: settings.bookingMinutes,
    timezone: settings.timezone,
    supportedLocales: settings.supportedLocales,
    themeTokens,
    featureFlags,
    siteConfig,
    qrGuardPublic,
    openingHours: hours.map((h) => ({
      weekday: h.weekday,
      openTime: h.openTime,
      closeTime: h.closeTime,
      isClosed: h.isClosed,
    })),
    qrPayEnabled,
    qrPayLabel,
    qrPayImageUrl,
    socialLinks: {
      instagram: typeof socialLinksRaw.instagram === 'string' ? socialLinksRaw.instagram : null,
      facebook: typeof socialLinksRaw.facebook === 'string' ? socialLinksRaw.facebook : null,
      tiktok: typeof socialLinksRaw.tiktok === 'string' ? socialLinksRaw.tiktok : null,
    },
  });
}
