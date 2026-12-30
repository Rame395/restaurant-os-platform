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

export const THEME_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  tokens: ThemeTokens;
}> = [
  {
    id: 'shabankyo-crimson',
    name: 'Shabankyo Classic',
    description: 'Warm rice-paper canvas with heritage crimson & charcoal ink',
    tokens: {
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
  },
  {
    id: 'kyoto-matcha',
    name: 'Kyoto Matcha',
    description: 'Pale stone paper with deep tea-house forest green',
    tokens: {
      canvas: '#F6F7F2',
      linen: '#EAECE3',
      white: '#FFFFFF',
      crimson: '#26533B',
      crimsonDark: '#1B3D2B',
      ink: '#171F1A',
      stone: '#5B655E',
      line: '#D5DBD0',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
  },
  {
    id: 'himalayan-saffron',
    name: 'Himalayan Saffron',
    description: 'Warm sandstone canvas with spiced marigold terracotta',
    tokens: {
      canvas: '#FBF7F0',
      linen: '#F3EAD8',
      white: '#FFFFFF',
      crimson: '#B84A14',
      crimsonDark: '#91380C',
      ink: '#1E1813',
      stone: '#6B5E52',
      line: '#DFD3BF',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
  },
  {
    id: 'bistro-espresso',
    name: 'Bistro Espresso',
    description: 'Oatmeal linen with roasted cacao & coffeehouse ink',
    tokens: {
      canvas: '#F8F5F0',
      linen: '#ECE6DC',
      white: '#FFFFFF',
      crimson: '#5C3A21',
      crimsonDark: '#422815',
      ink: '#191512',
      stone: '#665E57',
      line: '#DBD2C6',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
  },
  {
    id: 'coastal-indigo',
    name: 'Coastal Indigo',
    description: 'Crisp sea-salt paper with deep cobalt indigo accent',
    tokens: {
      canvas: '#F5F7FA',
      linen: '#E8EDF3',
      white: '#FFFFFF',
      crimson: '#1E40AF',
      crimsonDark: '#17328A',
      ink: '#141923',
      stone: '#5B6473',
      line: '#CFD8E3',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
  },
  {
    id: 'charcoal-brass',
    name: 'Charcoal & Brass',
    description: 'Warm alabaster canvas with antique brass & deep graphite',
    tokens: {
      canvas: '#F7F6F2',
      linen: '#EAE8E0',
      white: '#FFFFFF',
      crimson: '#8A6518',
      crimsonDark: '#6B4D10',
      ink: '#171716',
      stone: '#62605A',
      line: '#D9D5C9',
      ok: '#2E6F40',
      reserved: '#B4690E',
      occupied: '#9E1B1B',
      ready: '#1D4ED8',
    },
  },
];

export const HomeLayoutModeSchema = z.enum([
  'EDITORIAL',
  'BENTO_COLLAGE',
  'SPLIT_HERO',
  'CENTERED_LUXURY',
  'SLIDESHOW',
  'EXPRESS_MENU',
]);
export type HomeLayoutMode = z.infer<typeof HomeLayoutModeSchema>;

export const HeroElementTypeSchema = z.enum([
  'STATUS_PILL',
  'HEADLINE',
  'SUBTITLE',
  'SEARCH_BAR',
  'CTAS',
  'TRUST_BADGES',
  'PROMO_RIBBON',
  'QUICK_CHIPS',
  'SPOTLIGHT_CARD',
]);
export type HeroElementType = z.infer<typeof HeroElementTypeSchema>;

export const HeroFrameStyleSchema = z.enum(['RECTANGLE', 'SOFT', 'ARCH']);
export type HeroFrameStyle = z.infer<typeof HeroFrameStyleSchema>;

export const HeroFocalPointSchema = z.enum(['TOP', 'CENTER', 'BOTTOM']);
export type HeroFocalPoint = z.infer<typeof HeroFocalPointSchema>;

export const HeroElementItemSchema = z.object({
  id: z.string().min(1).max(48),
  type: HeroElementTypeSchema,
  visible: z.boolean().default(true),
});
export type HeroElementItem = z.infer<typeof HeroElementItemSchema>;

export const HeroSlideItemSchema = z.object({
  imageUrl: z.string().max(350_000),
  caption: z.string().trim().max(120).default(''),
  badge: z.string().trim().max(40).default(''),
});
export type HeroSlideItem = z.infer<typeof HeroSlideItemSchema>;

export const HeroTrustBadgeSchema = z.object({
  label: z.string().trim().min(1).max(60),
  sublabel: z.string().trim().max(40).default(''),
});
export type HeroTrustBadge = z.infer<typeof HeroTrustBadgeSchema>;

export const HeroQuickChipSchema = z.object({
  label: z.string().trim().min(1).max(36),
  href: z.string().trim().min(1).max(300),
});
export type HeroQuickChip = z.infer<typeof HeroQuickChipSchema>;

export const HeroSpotlightSchema = z.object({
  enabled: z.boolean().default(false),
  badge: z.string().trim().max(40).default("Chef's Pick"),
  title: z.string().trim().max(80).default(''),
  subtitle: z.string().trim().max(120).default(''),
  priceLabel: z.string().trim().max(24).default(''),
  imageUrl: z.string().max(350_000).nullable().default(null),
  ctaLabel: z.string().trim().max(32).default('Order now'),
  ctaHref: z.string().trim().max(300).default('/menu'),
});
export type HeroSpotlight = z.infer<typeof HeroSpotlightSchema>;

export const SiteFontPairingSchema = z.enum([
  'EDITORIAL_SERIF',
  'MODERN_SANS',
  'WARM_BISTRO',
  'BOLD_STREET',
]);
export type SiteFontPairing = z.infer<typeof SiteFontPairingSchema>;

export const SiteHeadingFontSchema = z.enum([
  'FRAUNCES',
  'PLAYFAIR',
  'CORMORANT',
  'LORA',
  'PLUS_JAKARTA',
  'SPACE_GROTESK',
  'OUTFIT',
  'OSWALD',
]);
export type SiteHeadingFont = z.infer<typeof SiteHeadingFontSchema>;

export const SiteBodyFontSchema = z.enum([
  'PLUS_JAKARTA',
  'INTER',
  'DM_SANS',
  'LORA',
  'OUTFIT',
  'SYSTEM',
]);
export type SiteBodyFont = z.infer<typeof SiteBodyFontSchema>;

export const SiteTypeScaleSchema = z.enum(['COMPACT', 'STANDARD', 'LARGE']);
export type SiteTypeScale = z.infer<typeof SiteTypeScaleSchema>;

export const SiteButtonStyleSchema = z.enum(['SOLID', 'PILL', 'OUTLINE']);
export type SiteButtonStyle = z.infer<typeof SiteButtonStyleSchema>;

export const SiteCornerRadiusSchema = z.enum(['SHARP', 'SOFT', 'ROUNDED']);
export type SiteCornerRadius = z.infer<typeof SiteCornerRadiusSchema>;

export const SiteHeaderStyleSchema = z.enum(['LIGHT', 'DARK']);
export type SiteHeaderStyle = z.infer<typeof SiteHeaderStyleSchema>;

export const SiteSurfaceToneSchema = z.enum(['LIGHT', 'DARK', 'ACCENT']);
export type SiteSurfaceTone = z.infer<typeof SiteSurfaceToneSchema>;

export const SiteBlockSurfaceSchema = z.enum(['AUTO', 'CANVAS', 'LINEN', 'DARK', 'ACCENT']);
export type SiteBlockSurface = z.infer<typeof SiteBlockSurfaceSchema>;

export const SiteBlockAlignSchema = z.enum(['LEFT', 'CENTER']);
export type SiteBlockAlign = z.infer<typeof SiteBlockAlignSchema>;

export const SiteBlockSpacingSchema = z.enum(['COMPACT', 'NORMAL', 'SPACIOUS']);
export type SiteBlockSpacing = z.infer<typeof SiteBlockSpacingSchema>;

export const SiteImageHeightSchema = z.enum(['SHORT', 'MEDIUM', 'TALL']);
export type SiteImageHeight = z.infer<typeof SiteImageHeightSchema>;

export const SiteImagePositionSchema = z.enum(['LEFT', 'RIGHT']);
export type SiteImagePosition = z.infer<typeof SiteImagePositionSchema>;

export const AnnouncementBarSchema = z.object({
  enabled: z.boolean().default(false),
  text: z.string().trim().max(160).default(''),
  linkLabel: z.string().trim().max(40).default(''),
  linkHref: z.string().trim().max(300).default('/menu'),
  tone: SiteSurfaceToneSchema.default('ACCENT'),
});
export type AnnouncementBarConfig = z.infer<typeof AnnouncementBarSchema>;

export const SiteGalleryPhotoSchema = z.object({
  imageUrl: z.string().max(350_000),
  caption: z.string().trim().max(120).default(''),
});
export type SiteGalleryPhoto = z.infer<typeof SiteGalleryPhotoSchema>;

export const SiteTestimonialItemSchema = z.object({
  author: z.string().trim().min(1).max(60),
  quote: z.string().trim().min(1).max(360),
  rating: z.number().int().min(1).max(5).default(5),
  source: z.string().trim().max(40).default('Google'),
});
export type SiteTestimonialItem = z.infer<typeof SiteTestimonialItemSchema>;

export const SiteFaqItemSchema = z.object({
  question: z.string().trim().min(1).max(160),
  answer: z.string().trim().min(1).max(500),
});
export type SiteFaqItem = z.infer<typeof SiteFaqItemSchema>;

export const SiteFeatureCardSchema = z.object({
  eyebrow: z.string().trim().max(40).default(''),
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().max(360).default(''),
  imageUrl: z.string().max(350_000).nullable().default(null),
  linkLabel: z.string().trim().max(40).default(''),
  linkHref: z.string().trim().max(300).default(''),
});
export type SiteFeatureCard = z.infer<typeof SiteFeatureCardSchema>;

export const SiteNavLinkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  href: z.string().trim().min(1).max(300),
  newTab: z.boolean().default(false),
});
export type SiteNavLink = z.infer<typeof SiteNavLinkSchema>;

export const HomeSectionTypeSchema = z.enum([
  'HERO',
  'HIGHLIGHTS',
  'MARQUEE',
  'SPECIALS',
  'OFFERS',
  'STORY',
  'BOOKING_CALLOUT',
  'GALLERY',
  'TESTIMONIALS',
  'FAQ',
  'CTA_BANNER',
  'LOCATION_HOURS',
  'RICH_SPLIT',
  'IMAGE_BANNER',
  'FEATURE_GRID',
  'RICH_TEXT',
]);
export type HomeSectionType = z.infer<typeof HomeSectionTypeSchema>;

export const HomeSectionBlockSchema = z.object({
  id: z.string().min(1).max(64),
  type: HomeSectionTypeSchema,
  visible: z.boolean().default(true),
  surface: SiteBlockSurfaceSchema.default('AUTO'),
  align: SiteBlockAlignSchema.default('LEFT'),
  spacing: SiteBlockSpacingSchema.default('NORMAL'),
  eyebrow: z.string().trim().max(80).default(''),
  title: z.string().trim().max(120).default(''),
  subtitle: z.string().trim().max(320).default(''),
  body: z.string().trim().max(3000).default(''),
  bullets: z.array(z.string().trim().min(1).max(160)).max(8).default([]),
  imageUrl: z.string().max(350_000).nullable().default(null),
  imageCaption: z.string().trim().max(140).default(''),
  imagePosition: SiteImagePositionSchema.default('RIGHT'),
  imageHeight: SiteImageHeightSchema.default('MEDIUM'),
  ctaLabel: z.string().trim().max(40).default(''),
  ctaHref: z.string().trim().max(300).default(''),
  secondaryCtaLabel: z.string().trim().max(40).default(''),
  secondaryCtaHref: z.string().trim().max(300).default(''),
  tone: SiteSurfaceToneSchema.default('DARK'),
  columns: z.number().int().min(2).max(4).default(3),
  photos: z.array(SiteGalleryPhotoSchema).max(12).default([]),
  cards: z.array(SiteFeatureCardSchema).max(8).default([]),
  testimonials: z.array(SiteTestimonialItemSchema).max(6).default([]),
  faqs: z.array(SiteFaqItemSchema).max(8).default([]),
});
export type HomeSectionBlock = z.infer<typeof HomeSectionBlockSchema>;

export const CustomPageSchema = z.object({
  id: z.string().min(1).max(64),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Page slug must use lowercase letters, numbers, and hyphens')
    .min(2)
    .max(60),
  title: z.string().trim().min(1).max(120),
  navLabel: z.string().trim().max(40).default(''),
  eyebrow: z.string().trim().max(60).default(''),
  subtitle: z.string().trim().max(320).default(''),
  heroImageUrl: z.string().max(350_000).nullable().default(null),
  published: z.boolean().default(true),
  showInNav: z.boolean().default(true),
  showInFooter: z.boolean().default(true),
  seoDescription: z.string().trim().max(240).default(''),
  sections: z.array(HomeSectionBlockSchema).max(20).default([]),
});
export type CustomPage = z.infer<typeof CustomPageSchema>;

export const SiteHighlightCardSchema = z.object({
  eyebrow: z.string().trim().max(24).default(''),
  title: z.string().trim().min(1).max(60),
  subtitle: z.string().trim().max(180).default(''),
  description: z.string().trim().max(500).default(''),
  imageUrl: z.string().max(350_000).nullable().default(null),
});
export type SiteHighlightCard = z.infer<typeof SiteHighlightCardSchema>;

export const SitePrincipleSchema = z.object({
  title: z.string().trim().min(1).max(80),
  body: z.string().trim().max(360).default(''),
});
export type SitePrinciple = z.infer<typeof SitePrincipleSchema>;

export const HeroConfigSchema = z.object({
  elements: z.array(HeroElementItemSchema).max(12).default([]),
  highlightWord: z.string().trim().max(40).default(''),
  align: SiteBlockAlignSchema.default('LEFT'),
  scrimOpacity: z.number().int().min(15).max(85).default(58),
  imageSide: SiteImagePositionSchema.default('RIGHT'),
  frameStyle: HeroFrameStyleSchema.default('SOFT'),
  focalPoint: HeroFocalPointSchema.default('CENTER'),
  videoUrl: z.string().max(2000).nullable().default(null),
  videoPosterUrl: z.string().max(350_000).nullable().default(null),
  showLiveStatus: z.boolean().default(true),
  statusPillText: z.string().trim().max(80).default(''),
  searchPlaceholder: z.string().trim().max(80).default('Search dishes, curries, momos, vegan…'),
  promoRibbonText: z.string().trim().max(120).default(''),
  promoRibbonCode: z.string().trim().max(24).default(''),
  primaryCtaHref: z.string().trim().max(300).default('/menu'),
  secondaryCtaHref: z.string().trim().max(300).default('/reservations'),
  trustBadges: z.array(HeroTrustBadgeSchema).max(4).default([]),
  quickChips: z.array(HeroQuickChipSchema).max(6).default([]),
  spotlight: HeroSpotlightSchema.default({}),
  gallerySlides: z.array(HeroSlideItemSchema).max(5).default([]),
});
export type HeroConfig = z.infer<typeof HeroConfigSchema>;

export function getDefaultHeroElements(mode: HomeLayoutMode = 'EDITORIAL'): HeroElementItem[] {
  const showSearch = mode === 'EXPRESS_MENU';
  const showChips = mode === 'EXPRESS_MENU';
  const showSpotlight = mode === 'SPLIT_HERO' || mode === 'BENTO_COLLAGE';
  return [
    { id: 'he-status', type: 'STATUS_PILL', visible: true },
    { id: 'he-headline', type: 'HEADLINE', visible: true },
    { id: 'he-subtitle', type: 'SUBTITLE', visible: true },
    { id: 'he-search', type: 'SEARCH_BAR', visible: showSearch },
    { id: 'he-ctas', type: 'CTAS', visible: true },
    { id: 'he-chips', type: 'QUICK_CHIPS', visible: showChips },
    { id: 'he-badges', type: 'TRUST_BADGES', visible: true },
    { id: 'he-ribbon', type: 'PROMO_RIBBON', visible: false },
    { id: 'he-spotlight', type: 'SPOTLIGHT_CARD', visible: showSpotlight },
  ];
}

export const SiteConfigSchema = z.object({
  layoutMode: HomeLayoutModeSchema.default('EDITORIAL'),
  heroConfig: HeroConfigSchema.default({}),
  fontPairing: SiteFontPairingSchema.default('EDITORIAL_SERIF'),
  headingFont: SiteHeadingFontSchema.nullable().default(null),
  bodyFont: SiteBodyFontSchema.nullable().default(null),
  typeScale: SiteTypeScaleSchema.default('STANDARD'),
  buttonStyle: SiteButtonStyleSchema.default('SOLID'),
  cornerRadius: SiteCornerRadiusSchema.default('SOFT'),
  headerStyle: SiteHeaderStyleSchema.default('LIGHT'),
  announcement: AnnouncementBarSchema.default({}),
  homeSections: z.array(HomeSectionBlockSchema).max(20).default([]),
  customNavLinks: z.array(SiteNavLinkSchema).max(6).default([]),
  customFooterLinks: z.array(SiteNavLinkSchema).max(6).default([]),
  customPages: z.array(CustomPageSchema).max(15).default([]),
  logoUrl: z.string().max(350_000).nullable().default(null),
  cuisineTags: z.array(z.string().trim().min(1).max(40)).max(6).default([]),
  heroEyebrow: z.string().trim().max(80).default(''),
  heroTitle: z.string().trim().max(120).default(''),
  heroSubtitle: z.string().trim().max(260).default(''),
  heroImageUrl: z.string().max(350_000).nullable().default(null),
  primaryCtaLabel: z.string().trim().max(40).default(''),
  secondaryCtaLabel: z.string().trim().max(40).default(''),
  showHighlights: z.boolean().default(true),
  showMarquee: z.boolean().default(true),
  showSpecials: z.boolean().default(true),
  showCategoriesStrip: z.boolean().default(true),
  showStatsRow: z.boolean().default(true),
  highlights: z.array(SiteHighlightCardSchema).max(4).default([]),
  marqueeItems: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
  storyEyebrow: z.string().trim().max(80).default(''),
  storyTitle: z.string().trim().max(140).default(''),
  storyParagraphs: z.array(z.string().trim().min(1).max(700)).max(5).default([]),
  storyImage1Url: z.string().max(350_000).nullable().default(null),
  storyImage2Url: z.string().max(350_000).nullable().default(null),
  principlesTitle: z.string().trim().max(120).default(''),
  principlesLead: z.string().trim().max(300).default(''),
  principles: z.array(SitePrincipleSchema).max(4).default([]),
  footerBlurb: z.string().trim().max(240).default(''),
});
export type SiteConfig = z.infer<typeof SiteConfigSchema>;

const LEGACY_FONT_PAIRING_MAP: Record<
  SiteFontPairing,
  { headingFont: SiteHeadingFont; bodyFont: SiteBodyFont }
> = {
  EDITORIAL_SERIF: { headingFont: 'FRAUNCES', bodyFont: 'PLUS_JAKARTA' },
  MODERN_SANS: { headingFont: 'PLUS_JAKARTA', bodyFont: 'INTER' },
  WARM_BISTRO: { headingFont: 'LORA', bodyFont: 'PLUS_JAKARTA' },
  BOLD_STREET: { headingFont: 'SPACE_GROTESK', bodyFont: 'DM_SANS' },
};

export function resolveEffectiveFonts(
  site?: Partial<SiteConfig> | null,
): { headingFont: SiteHeadingFont; bodyFont: SiteBodyFont } {
  const pairing = site?.fontPairing ?? 'EDITORIAL_SERIF';
  const fallback = LEGACY_FONT_PAIRING_MAP[pairing] ?? LEGACY_FONT_PAIRING_MAP.EDITORIAL_SERIF;
  return {
    headingFont: site?.headingFont ?? fallback.headingFont,
    bodyFont: site?.bodyFont ?? fallback.bodyFont,
  };
}

function makeCoreBlock(type: HomeSectionType, visible = true): HomeSectionBlock {
  return HomeSectionBlockSchema.parse({
    id: `core-${type.toLowerCase()}`,
    type,
    visible,
  });
}

export function getDefaultHomeSections(site: Partial<SiteConfig> = {}): HomeSectionBlock[] {
  const mode = site.layoutMode ?? 'EDITORIAL';
  const showHighlights = site.showHighlights ?? true;
  const showMarquee = site.showMarquee ?? true;
  const showSpecials = (site.showSpecials ?? true) || (site.showCategoriesStrip ?? true);

  if (mode === 'EXPRESS_MENU') {
    return [
      makeCoreBlock('HERO', true),
      makeCoreBlock('SPECIALS', showSpecials),
      makeCoreBlock('HIGHLIGHTS', showHighlights),
      makeCoreBlock('MARQUEE', showMarquee),
      makeCoreBlock('OFFERS', true),
      makeCoreBlock('STORY', true),
      makeCoreBlock('BOOKING_CALLOUT', true),
    ];
  }

  return [
    makeCoreBlock('HERO', true),
    makeCoreBlock('HIGHLIGHTS', showHighlights),
    makeCoreBlock('MARQUEE', showMarquee),
    makeCoreBlock('SPECIALS', showSpecials),
    makeCoreBlock('OFFERS', true),
    makeCoreBlock('STORY', true),
    makeCoreBlock('BOOKING_CALLOUT', true),
  ];
}

export const SocialLinksSchema = z.object({
  instagram: z.string().nullable().optional(),
  facebook: z.string().nullable().optional(),
  tiktok: z.string().nullable().optional(),
});
export type SocialLinks = z.infer<typeof SocialLinksSchema>;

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

export const QrGeoModeSchema = z.enum(['OFF', 'WARN', 'STRICT']);
export type QrGeoMode = z.infer<typeof QrGeoModeSchema>;

export const QrOrderGuardConfigSchema = z.object({
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  qrRadiusMeters: z.number().int().min(30).max(5000).default(200),
  deliveryRadiusKm: z.number().min(0.5).max(100).default(8),
  geoMode: QrGeoModeSchema.default('OFF'),
  requireSeatedTableForQr: z.boolean().default(false),
  requireDailyTableCode: z.boolean().default(false),
  dailyTableCode: z.string().trim().max(12).default(''),
  maxPendingQrOrdersPerTable: z.number().int().min(1).max(20).default(3),
  maxUnapprovedOrderMinor: z.number().int().min(0).max(500_000).default(0),
  trustedWifiIps: z.array(z.string().trim().min(3).max(64)).max(10).default([]),
});
export type QrOrderGuardConfig = z.infer<typeof QrOrderGuardConfigSchema>;

export const QrGuardPublicSchema = z.object({
  geoMode: QrGeoModeSchema.default('OFF'),
  qrRadiusMeters: z.number().int().default(200),
  deliveryRadiusKm: z.number().default(8),
  hasVenueLocation: z.boolean().default(false),
  requireSeatedTableForQr: z.boolean().default(false),
  requireDailyTableCode: z.boolean().default(false),
});
export type QrGuardPublic = z.infer<typeof QrGuardPublicSchema>;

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
  siteConfig: SiteConfigSchema.default({}),
  qrGuardPublic: QrGuardPublicSchema.default({}),
  openingHours: z.array(OpeningHoursItemSchema),
  qrPayEnabled: z.boolean().optional(),
  qrPayLabel: z.string().nullable().optional(),
  qrPayImageUrl: z.string().nullable().optional(),
  socialLinks: SocialLinksSchema,
});
export type PublicSettingsResponse = z.infer<typeof PublicSettingsResponseSchema>;
