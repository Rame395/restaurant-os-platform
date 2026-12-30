'use client';

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import {
  AdminSettingsResponseSchema,
  getDefaultHeroElements,
  getDefaultHomeSections,
  HeroConfigSchema,
  resolveEffectiveFonts,
  THEME_PRESETS,
  type AdminSettingsResponse,
  type CustomPage,
  type HomeSectionBlock,
  type HomeSectionType,
  type SiteBodyFont,
  type SiteButtonStyle,
  type SiteConfig,
  type SiteCornerRadius,
  type SiteHeaderStyle,
  type SiteHeadingFont,
  type SiteHighlightCard,
  type SitePrinciple,
  type SiteSurfaceTone,
  type SiteTypeScale,
  type SocialLinks,
  type ThemeTokens,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api-client';
import { AdminCustomBlockInspector } from './AdminCustomBlockInspector';
import { AdminHeroBuilder } from './AdminHeroBuilder';
import { StudioImageField } from './AdminMediaLibraryModal';

interface AdminWebsiteCustomizerProps {
  settings: AdminSettingsResponse;
  mediaConfigured: boolean;
  onSaved: (updated: AdminSettingsResponse) => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

type StudioTab = 'pages' | 'sections' | 'header' | 'design' | 'story';
type PreviewViewport = 'desktop' | 'tablet' | 'mobile';

interface StudioSnapshot {
  themeTokens: ThemeTokens;
  siteConfig: SiteConfig;
  sections: HomeSectionBlock[];
  socialLinks: SocialLinks;
}

const SECTION_LABELS: Record<HomeSectionType, { title: string; subtitle: string; custom?: boolean }> = {
  HERO: { title: 'Hero Banner', subtitle: 'Headline, CTAs & layout mode' },
  HIGHLIGHTS: { title: 'Highlights Bar', subtitle: 'Up to 4 regional or kitchen cards' },
  MARQUEE: { title: 'Scrolling Ticker', subtitle: 'Signature dish strip' },
  SPECIALS: { title: 'Specials & Categories', subtitle: 'Top dishes & deals link' },
  OFFERS: { title: 'Offers & Events', subtitle: 'Promotions from Offers tab' },
  STORY: { title: 'Brand Story & Stats', subtitle: 'Photos, story accordion & stats' },
  BOOKING_CALLOUT: { title: 'Table Booking Callout', subtitle: 'Live tonight availability' },
  RICH_SPLIT: { title: 'Media & Text Split', subtitle: 'Photo + rich text & checklist', custom: true },
  IMAGE_BANNER: { title: 'Photo Banner', subtitle: 'Full-width image hero band', custom: true },
  FEATURE_GRID: { title: 'Feature Cards Grid', subtitle: '2–4 column cards with photos', custom: true },
  GALLERY: { title: 'Photo Gallery', subtitle: 'Up to 12 photos in 2–4 columns', custom: true },
  RICH_TEXT: { title: 'Rich Text Section', subtitle: 'Editorial paragraphs & CTA', custom: true },
  TESTIMONIALS: { title: 'Guest Testimonials', subtitle: 'Starred customer reviews', custom: true },
  FAQ: { title: 'FAQ Accordion', subtitle: 'Halal, allergens & parking answers', custom: true },
  CTA_BANNER: { title: 'Promo CTA Banner', subtitle: 'Bold offer or event callout', custom: true },
  LOCATION_HOURS: { title: 'Location & Hours', subtitle: 'Address, phone & opening times', custom: true },
};

const CUSTOM_BLOCK_PALETTE: Array<{
  type: HomeSectionType;
  label: string;
  desc: string;
}> = [
  { type: 'RICH_SPLIT', label: '+ Media & Text Split', desc: 'Photo left/right + copy + bullets' },
  { type: 'IMAGE_BANNER', label: '+ Photo Banner', desc: 'Full-bleed image strip + overlay CTA' },
  { type: 'FEATURE_GRID', label: '+ Feature Cards', desc: '2–4 illustrated highlight cards' },
  { type: 'GALLERY', label: '+ Photo Gallery', desc: 'Up to 12 photos (supports batch upload)' },
  { type: 'RICH_TEXT', label: '+ Rich Text Article', desc: 'Long-form storytelling & CTA' },
  { type: 'TESTIMONIALS', label: '+ Testimonials', desc: 'Guest quotes & 5-star ratings' },
  { type: 'FAQ', label: '+ FAQ Accordion', desc: 'Expandable common questions' },
  { type: 'CTA_BANNER', label: '+ Promo CTA Banner', desc: 'Solid accent/dark promotional box' },
  { type: 'LOCATION_HOURS', label: '+ Location & Hours', desc: 'Live address & opening schedule' },
];

const HEADING_FONT_OPTIONS: Array<{ id: SiteHeadingFont; name: string; tag: string; cssVar: string }> = [
  { id: 'FRAUNCES', name: 'Fraunces', tag: 'Warm Editorial Serif', cssVar: 'var(--font-fraunces), Georgia, serif' },
  { id: 'PLAYFAIR', name: 'Playfair Display', tag: 'Classic High-Contrast Serif', cssVar: 'var(--font-playfair), Georgia, serif' },
  { id: 'CORMORANT', name: 'Cormorant Garamond', tag: 'Fine-Dining Serif', cssVar: 'var(--font-cormorant), Georgia, serif' },
  { id: 'LORA', name: 'Lora', tag: 'Contemporary Book Serif', cssVar: 'var(--font-lora), Georgia, serif' },
  { id: 'PLUS_JAKARTA', name: 'Plus Jakarta Sans', tag: 'Clean Modern Sans', cssVar: 'var(--font-jakarta), system-ui, sans-serif' },
  { id: 'SPACE_GROTESK', name: 'Space Grotesk', tag: 'Bold Geometric Street', cssVar: 'var(--font-space-grotesk), system-ui, sans-serif' },
  { id: 'OUTFIT', name: 'Outfit', tag: 'Rounded Casual Modern', cssVar: 'var(--font-outfit), system-ui, sans-serif' },
  { id: 'OSWALD', name: 'Oswald', tag: 'Condensed Impact Display', cssVar: 'var(--font-oswald), system-ui, sans-serif' },
];

const BODY_FONT_OPTIONS: Array<{ id: SiteBodyFont; name: string; cssVar: string }> = [
  { id: 'PLUS_JAKARTA', name: 'Plus Jakarta Sans', cssVar: 'var(--font-jakarta), system-ui, sans-serif' },
  { id: 'INTER', name: 'Inter Clean', cssVar: 'var(--font-inter), system-ui, sans-serif' },
  { id: 'DM_SANS', name: 'DM Sans', cssVar: 'var(--font-dm-sans), system-ui, sans-serif' },
  { id: 'OUTFIT', name: 'Outfit Soft', cssVar: 'var(--font-outfit), system-ui, sans-serif' },
  { id: 'LORA', name: 'Lora Editorial', cssVar: 'var(--font-lora), Georgia, serif' },
  { id: 'SYSTEM', name: 'System Native', cssVar: 'system-ui, sans-serif' },
];

const STARTER_STYLE_PRESETS: Array<{
  id: string;
  name: string;
  desc: string;
  patch: Partial<SiteConfig>;
}> = [
  {
    id: 'fine-dining',
    name: 'Fine Dining Editorial',
    desc: 'Cormorant serif · Soft radius · Solid CTA',
    patch: {
      layoutMode: 'EDITORIAL',
      headingFont: 'CORMORANT',
      bodyFont: 'LORA',
      typeScale: 'STANDARD',
      cornerRadius: 'SHARP',
      buttonStyle: 'OUTLINE',
      headerStyle: 'DARK',
    },
  },
  {
    id: 'street-kitchen',
    name: 'Modern Street Kitchen',
    desc: 'Space Grotesk · Rounded pill · Express feel',
    patch: {
      layoutMode: 'SPLIT_HERO',
      headingFont: 'SPACE_GROTESK',
      bodyFont: 'DM_SANS',
      typeScale: 'LARGE',
      cornerRadius: 'ROUNDED',
      buttonStyle: 'PILL',
      headerStyle: 'LIGHT',
    },
  },
  {
    id: 'warm-bistro',
    name: 'Warm Family Bistro',
    desc: 'Playfair Display · Soft corners · Inviting',
    patch: {
      layoutMode: 'SPLIT_HERO',
      headingFont: 'PLAYFAIR',
      bodyFont: 'PLUS_JAKARTA',
      typeScale: 'STANDARD',
      cornerRadius: 'SOFT',
      buttonStyle: 'SOLID',
      headerStyle: 'LIGHT',
    },
  },
  {
    id: 'express-takeaway',
    name: 'Express Takeaway',
    desc: 'Oswald impact · Crisp cards · Order-first',
    patch: {
      layoutMode: 'EXPRESS_MENU',
      headingFont: 'OSWALD',
      bodyFont: 'INTER',
      typeScale: 'COMPACT',
      cornerRadius: 'SHARP',
      buttonStyle: 'SOLID',
      headerStyle: 'DARK',
    },
  },
];

const RADIUS_OPTIONS: Array<{ id: SiteCornerRadius; label: string; px: string }> = [
  { id: 'SHARP', label: 'Sharp', px: '2px' },
  { id: 'SOFT', label: 'Soft', px: '6px' },
  { id: 'ROUNDED', label: 'Rounded', px: '12px' },
];

const SCALE_OPTIONS: Array<{ id: SiteTypeScale; label: string }> = [
  { id: 'COMPACT', label: 'Compact' },
  { id: 'STANDARD', label: 'Standard' },
  { id: 'LARGE', label: 'Large' },
];

const BUTTON_OPTIONS: Array<{ id: SiteButtonStyle; label: string }> = [
  { id: 'SOLID', label: 'Solid Fill' },
  { id: 'PILL', label: 'Pill Rounded' },
  { id: 'OUTLINE', label: 'Outlined' },
];

const TOKEN_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: 'canvas', label: 'Page Canvas' },
  { key: 'linen', label: 'Secondary Surface' },
  { key: 'crimson', label: 'Primary Accent' },
  { key: 'crimsonDark', label: 'Accent Hover' },
  { key: 'ink', label: 'Primary Ink' },
  { key: 'stone', label: 'Muted Stone' },
  { key: 'line', label: 'Border Line' },
];

function slugifyText(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function resolveSectionsFromConfig(cfg: SiteConfig): HomeSectionBlock[] {
  return cfg.homeSections && cfg.homeSections.length > 0
    ? cfg.homeSections
    : getDefaultHomeSections(cfg);
}

function makeEmptyBlock(type: HomeSectionType, uid: string): HomeSectionBlock {
  const base: HomeSectionBlock = {
    id: uid,
    type,
    visible: true,
    surface: 'AUTO',
    align: 'LEFT',
    spacing: 'NORMAL',
    eyebrow: '',
    title: '',
    subtitle: '',
    body: '',
    bullets: [],
    imageUrl: null,
    imageCaption: '',
    imagePosition: 'RIGHT',
    imageHeight: 'MEDIUM',
    ctaLabel: '',
    ctaHref: '',
    secondaryCtaLabel: '',
    secondaryCtaHref: '',
    tone: 'DARK',
    columns: 3,
    photos: [],
    cards: [],
    testimonials: [],
    faqs: [],
  };

  switch (type) {
    case 'RICH_SPLIT':
      return {
        ...base,
        eyebrow: 'Signature craft',
        title: 'Made fresh in our kitchen every day',
        subtitle: 'Seasonal produce, house spice blends, and dedicated hospitality.',
        body: 'Tell the story behind a seasonal tasting menu, private dining space, or chef technique.\n\nPair crisp photography on either side with concise bullet highlights and direct booking buttons.',
        bullets: ['Freshly prepared to order', 'Vegan & Halal options available', 'Walk-ins & bookings welcome'],
        ctaLabel: 'Explore menu',
        ctaHref: '/menu',
      };
    case 'IMAGE_BANNER':
      return {
        ...base,
        eyebrow: 'Evening service',
        title: 'Book your table or private celebration',
        subtitle: 'Open Tuesday through Sunday for dine-in, collection, and local delivery.',
        ctaLabel: 'Reserve a table',
        ctaHref: '/reservations',
        imageHeight: 'MEDIUM',
      };
    case 'FEATURE_GRID':
      return {
        ...base,
        eyebrow: 'What we offer',
        title: 'Experiences & Dining Spaces',
        columns: 3,
        cards: [
          { eyebrow: '01', title: 'Main Dining Room', body: 'Intimate tables for date nights & family dinners.', imageUrl: null, linkLabel: 'Reserve', linkHref: '/reservations' },
          { eyebrow: '02', title: 'Takeaway & Delivery', body: 'Packed hot for quick collection or local doorstep delivery.', imageUrl: null, linkLabel: 'Order Online', linkHref: '/menu' },
          { eyebrow: '03', title: 'Group Celebrations', body: 'Shared banquets for birthdays & corporate evenings.', imageUrl: null, linkLabel: 'Enquire', linkHref: '/contact' },
        ],
      };
    case 'RICH_TEXT':
      return {
        ...base,
        eyebrow: 'Information',
        title: 'House notes & sourcing promise',
        body: 'Share longer editorial stories, sourcing notes, dietary commitments, or event guidelines.\n\nSeparate paragraphs with a blank line for effortless readability.',
      };
    case 'GALLERY':
      return {
        ...base,
        eyebrow: 'Atmosphere',
        title: 'Inside our kitchen & dining room',
        subtitle: 'Freshly plated dishes and warm evening service.',
        tone: 'LIGHT',
      };
    case 'TESTIMONIALS':
      return {
        ...base,
        eyebrow: 'Guest reviews',
        title: 'Loved by locals & regulars',
        tone: 'LIGHT',
        testimonials: [
          { author: 'Maya S.', quote: 'Fresh flavours, quick table service, and incredible hospitality.', rating: 5, source: 'Google' },
          { author: 'Daniel K.', quote: 'Booked online in seconds and food arrived piping hot.', rating: 5, source: 'Local Guide' },
        ],
      };
    case 'FAQ':
      return {
        ...base,
        eyebrow: 'Good to know',
        title: 'Frequently asked questions',
        tone: 'LIGHT',
        faqs: [
          { question: 'Do you cater for allergies and dietary needs?', answer: 'Yes — every dish lists the 14 UK allergens and can be adjusted by our kitchen.' },
          { question: 'Can we book for larger groups or celebrations?', answer: 'Groups of 6+ can reserve tables together online or message us for set menus.' },
        ],
      };
    case 'CTA_BANNER':
      return {
        ...base,
        eyebrow: 'Limited offer',
        title: 'Private dining & catering for your next event',
        subtitle: 'Custom party platters and dedicated hospitality for 15–80 guests.',
        ctaLabel: 'Enquire now',
        ctaHref: '/contact',
        tone: 'ACCENT',
      };
    case 'LOCATION_HOURS':
    default:
      return {
        ...base,
        eyebrow: 'Visit us',
        title: 'Location & Opening Hours',
        subtitle: 'Walk-ins welcome daily alongside online reservations.',
        tone: 'LIGHT',
      };
  }
}

function buildSectionSeed(type: HomeSectionType): HomeSectionBlock {
  const uid = `blk-${type.toLowerCase()}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
  return makeEmptyBlock(type, uid);
}

const PAGE_TEMPLATES: Array<{
  id: string;
  label: string;
  desc: string;
  build: (existingSlugs: Set<string>) => CustomPage;
}> = [
  {
    id: 'blank',
    label: 'Blank Page',
    desc: 'Empty canvas ready for your own blocks',
    build: (existing) => {
      let slug = 'custom-page';
      let n = 2;
      while (existing.has(slug)) {
        slug = `custom-page-${n++}`;
      }
      return {
        id: `pg-${Date.now().toString(36)}`,
        slug,
        title: 'New Custom Page',
        navLabel: 'Info',
        eyebrow: 'Information',
        subtitle: 'Add rich media, galleries, FAQs, and calls to action below.',
        heroImageUrl: null,
        published: true,
        showInNav: true,
        showInFooter: true,
        seoDescription: '',
        sections: [makeEmptyBlock('RICH_TEXT', `blk-text-${Date.now().toString(36)}`)],
      };
    },
  },
  {
    id: 'catering',
    label: 'Private Dining & Catering',
    desc: 'Split showcase, party platters grid & FAQ',
    build: (existing) => {
      let slug = 'catering';
      let n = 2;
      while (existing.has(slug)) {
        slug = `catering-${n++}`;
      }
      return {
        id: `pg-${Date.now().toString(36)}`,
        slug,
        title: 'Private Dining & Catering',
        navLabel: 'Catering',
        eyebrow: 'Events & Parties',
        subtitle: 'Tailored banquets, office lunches, and private tables prepared fresh.',
        heroImageUrl: null,
        published: true,
        showInNav: true,
        showInFooter: true,
        seoDescription: 'Event catering and private dining platters made to order.',
        sections: [
          makeEmptyBlock('RICH_SPLIT', `blk-split-${Date.now().toString(36)}`),
          makeEmptyBlock('FEATURE_GRID', `blk-grid-${Date.now().toString(36)}`),
          makeEmptyBlock('FAQ', `blk-faq-${Date.now().toString(36)}`),
          makeEmptyBlock('CTA_BANNER', `blk-cta-${Date.now().toString(36)}`),
        ],
      };
    },
  },
  {
    id: 'dietary',
    label: 'Halal & Allergen Guide',
    desc: 'Kitchen sourcing standards & allergen FAQ',
    build: (existing) => {
      let slug = 'halal-allergens';
      let n = 2;
      while (existing.has(slug)) {
        slug = `halal-allergens-${n++}`;
      }
      return {
        id: `pg-${Date.now().toString(36)}`,
        slug,
        title: 'Halal & Allergen Guide',
        navLabel: 'Dietary',
        eyebrow: 'Kitchen Transparency',
        subtitle: 'All 14 UK allergens tracked per dish with clear preparation notes.',
        heroImageUrl: null,
        published: true,
        showInNav: true,
        showInFooter: true,
        seoDescription: 'Halal certification and full UK allergen guidance.',
        sections: [
          makeEmptyBlock('RICH_TEXT', `blk-text-${Date.now().toString(36)}`),
          makeEmptyBlock('FAQ', `blk-faq-${Date.now().toString(36)}`),
          makeEmptyBlock('LOCATION_HOURS', `blk-loc-${Date.now().toString(36)}`),
        ],
      };
    },
  },
  {
    id: 'careers',
    label: 'Careers & Join Our Team',
    desc: 'Culture intro, roles grid & application CTA',
    build: (existing) => {
      let slug = 'careers';
      let n = 2;
      while (existing.has(slug)) {
        slug = `careers-${n++}`;
      }
      return {
        id: `pg-${Date.now().toString(36)}`,
        slug,
        title: 'Join Our Kitchen & Floor Team',
        navLabel: 'Careers',
        eyebrow: 'Hiring Now',
        subtitle: 'Competitive pay, staff meals, and room to grow with our hospitality team.',
        heroImageUrl: null,
        published: true,
        showInNav: false,
        showInFooter: true,
        seoDescription: 'Open kitchen and front-of-house hospitality roles.',
        sections: [
          makeEmptyBlock('FEATURE_GRID', `blk-grid-${Date.now().toString(36)}`),
          makeEmptyBlock('CTA_BANNER', `blk-cta-${Date.now().toString(36)}`),
        ],
      };
    },
  },
];

export function AdminWebsiteCustomizer({
  settings,
  mediaConfigured,
  onSaved,
  onFlash,
  onError,
}: AdminWebsiteCustomizerProps) {
  const [themeTokens, setThemeTokens] = useState<ThemeTokens>(settings.themeTokens);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(settings.siteConfig);
  const [sections, setSections] = useState<HomeSectionBlock[]>(() =>
    resolveSectionsFromConfig(settings.siteConfig),
  );
  const [activePageId, setActivePageId] = useState<'home' | string>('home');
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    () => resolveSectionsFromConfig(settings.siteConfig)[0]?.id ?? 'core-hero',
  );
  const [studioTab, setStudioTab] = useState<StudioTab>('sections');
  const [viewport, setViewport] = useState<PreviewViewport>('desktop');
  const [addBlockOpen, setAddBlockOpen] = useState(false);

  const [socialLinks, setSocialLinks] = useState<SocialLinks>(settings.socialLinks ?? {});
  const [cuisineTagsText, setCuisineTagsText] = useState(
    settings.siteConfig.cuisineTags.join(', '),
  );
  const [marqueeText, setMarqueeText] = useState(settings.siteConfig.marqueeItems.join('\n'));
  const [storyText, setStoryText] = useState(
    settings.siteConfig.storyParagraphs.join('\n\n'),
  );
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedHeroElId, setSelectedHeroElId] = useState<string | null>(null);
  const [draggingSectionId, setDraggingSectionId] = useState<string | null>(null);
  const [dragOverSectionId, setDragOverSectionId] = useState<string | null>(null);
  const [baselineSignature, setBaselineSignature] = useState(() =>
    JSON.stringify({
      themeTokens: settings.themeTokens,
      siteConfig: settings.siteConfig,
      sections: resolveSectionsFromConfig(settings.siteConfig),
      socialLinks: settings.socialLinks ?? {},
    }),
  );

  // Undo / Redo bounded history stack
  const [undoStack, setUndoStack] = useState<StudioSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<StudioSnapshot[]>([]);
  const latestRef = useRef<StudioSnapshot>({
    themeTokens,
    siteConfig,
    sections,
    socialLinks,
  });
  latestRef.current = { themeTokens, siteConfig, sections, socialLinks };

  const pushHistory = () => {
    const snap: StudioSnapshot = JSON.parse(JSON.stringify(latestRef.current));
    setUndoStack((prev) => [...prev.slice(-24), snap]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    if (!prevSnap) return;
    const currSnap: StudioSnapshot = JSON.parse(JSON.stringify(latestRef.current));
    setRedoStack((r) => [...r.slice(-24), currSnap]);
    setUndoStack((u) => u.slice(0, -1));
    setThemeTokens(prevSnap.themeTokens);
    setSiteConfig(prevSnap.siteConfig);
    setSections(prevSnap.sections);
    setSocialLinks(prevSnap.socialLinks);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    if (!nextSnap) return;
    const currSnap: StudioSnapshot = JSON.parse(JSON.stringify(latestRef.current));
    setUndoStack((u) => [...u.slice(-24), currSnap]);
    setRedoStack((r) => r.slice(0, -1));
    setThemeTokens(nextSnap.themeTokens);
    setSiteConfig(nextSnap.siteConfig);
    setSections(nextSnap.sections);
    setSocialLinks(nextSnap.socialLinks);
  };

  useEffect(() => {
    const resolved = resolveSectionsFromConfig(settings.siteConfig);
    setThemeTokens(settings.themeTokens);
    setSiteConfig(settings.siteConfig);
    setSections(resolved);
    setSelectedSectionId((prev) =>
      resolved.some((s) => s.id === prev) ? prev : resolved[0]?.id ?? 'core-hero',
    );
    setSocialLinks(settings.socialLinks ?? {});
    setCuisineTagsText(settings.siteConfig.cuisineTags.join(', '));
    setMarqueeText(settings.siteConfig.marqueeItems.join('\n'));
    setStoryText(settings.siteConfig.storyParagraphs.join('\n\n'));
    setUndoStack([]);
    setRedoStack([]);
    setBaselineSignature(
      JSON.stringify({
        themeTokens: settings.themeTokens,
        siteConfig: settings.siteConfig,
        sections: resolved,
        socialLinks: settings.socialLinks ?? {},
      }),
    );
  }, [settings]);

  const currentSignature = JSON.stringify({
    themeTokens,
    siteConfig,
    sections,
    socialLinks,
  });
  const isDirty =
    currentSignature !== baselineSignature ||
    cuisineTagsText !== settings.siteConfig.cuisineTags.join(', ') ||
    marqueeText !== settings.siteConfig.marqueeItems.join('\n') ||
    storyText !== settings.siteConfig.storyParagraphs.join('\n\n');

  const customPages = siteConfig.customPages ?? [];
  const activeCustomPage =
    activePageId === 'home'
      ? null
      : customPages.find((p) => p.id === activePageId) ?? null;

  const currentSections = activeCustomPage ? activeCustomPage.sections : sections;
  const selectedSection =
    currentSections.find((s) => s.id === selectedSectionId) ?? currentSections[0] ?? null;

  const switchToPage = (pageId: 'home' | string) => {
    setActivePageId(pageId);
    if (pageId === 'home') {
      setSelectedSectionId(sections[0]?.id ?? '');
    } else {
      const pg = customPages.find((p) => p.id === pageId);
      setSelectedSectionId(pg?.sections[0]?.id ?? '');
    }
  };

  const setCurrentSections = (updater: (prev: HomeSectionBlock[]) => HomeSectionBlock[]) => {
    if (activeCustomPage) {
      setSiteConfig((prev) => ({
        ...prev,
        customPages: (prev.customPages ?? []).map((p) =>
          p.id === activeCustomPage.id ? { ...p, sections: updater(p.sections) } : p,
        ),
      }));
    } else {
      setSections(updater);
    }
  };

  const updateSection = (id: string, patch: Partial<HomeSectionBlock>) => {
    setCurrentSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    pushHistory();
    setCurrentSections((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return next;
    });
  };

  const reorderSections = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    pushHistory();
    setCurrentSections((prev) => {
      const fromIdx = prev.findIndex((s) => s.id === fromId);
      const toIdx = prev.findIndex((s) => s.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [item] = next.splice(fromIdx, 1);
      if (!item) return prev;
      next.splice(toIdx, 0, item);
      return next;
    });
  };

  const addCustomSection = (type: HomeSectionType) => {
    if (currentSections.length >= 20) return;
    pushHistory();
    const created = buildSectionSeed(type);
    setCurrentSections((prev) => [...prev, created]);
    setSelectedSectionId(created.id);
    setAddBlockOpen(false);
    setStudioTab('sections');
  };

  const duplicateSection = (sec: HomeSectionBlock) => {
    if (currentSections.length >= 20) return;
    pushHistory();
    const clone: HomeSectionBlock = {
      ...JSON.parse(JSON.stringify(sec)),
      id: `blk-${sec.type.toLowerCase()}-${Date.now().toString(36)}`,
      title: sec.title.trim() ? `${sec.title.trim()} (Copy)` : '',
    };
    setCurrentSections((prev) => {
      const idx = prev.findIndex((s) => s.id === sec.id);
      if (idx === -1) return [...prev, clone];
      const next = [...prev];
      next.splice(idx + 1, 0, clone);
      return next;
    });
    setSelectedSectionId(clone.id);
  };

  const removeCustomSection = (id: string) => {
    pushHistory();
    setCurrentSections((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (selectedSectionId === id) {
        setSelectedSectionId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const updateCustomPage = (pageId: string, patch: Partial<CustomPage>) => {
    setSiteConfig((prev) => ({
      ...prev,
      customPages: (prev.customPages ?? []).map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
    }));
  };

  const addPageFromTemplate = (templateId: string) => {
    if (customPages.length >= 15) return;
    const tpl = PAGE_TEMPLATES.find((t) => t.id === templateId) ?? PAGE_TEMPLATES[0];
    if (!tpl) return;
    pushHistory();
    const existingSlugs = new Set(customPages.map((p) => p.slug));
    const created = tpl.build(existingSlugs);
    setSiteConfig((prev) => ({
      ...prev,
      customPages: [...(prev.customPages ?? []), created],
    }));
    setActivePageId(created.id);
    setSelectedSectionId(created.sections[0]?.id ?? '');
    onFlash(`Created page "/p/${created.slug}"`);
  };

  const deleteCustomPage = (pageId: string) => {
    pushHistory();
    setSiteConfig((prev) => ({
      ...prev,
      customPages: (prev.customPages ?? []).filter((p) => p.id !== pageId),
    }));
    if (activePageId === pageId) {
      setActivePageId('home');
      setSelectedSectionId(sections[0]?.id ?? '');
    }
  };

  const updateHighlight = (index: number, patch: Partial<SiteHighlightCard>) => {
    setSiteConfig((prev) => ({
      ...prev,
      highlights: prev.highlights.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    }));
  };

  const addHighlight = () => {
    pushHistory();
    setSiteConfig((prev) => {
      if (prev.highlights.length >= 4) return prev;
      const nextNum = String(prev.highlights.length + 1).padStart(2, '0');
      return {
        ...prev,
        highlights: [
          ...prev.highlights,
          { eyebrow: nextNum, title: 'House Special', subtitle: 'Cooked fresh to order', description: '', imageUrl: null },
        ],
      };
    });
  };

  const moveHighlight = (index: number, delta: -1 | 1) => {
    pushHistory();
    setSiteConfig((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.highlights.length) return prev;
      const next = [...prev.highlights];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return { ...prev, highlights: next };
    });
  };

  const removeHighlight = (index: number) => {
    pushHistory();
    setSiteConfig((prev) => ({
      ...prev,
      highlights: prev.highlights.filter((_, i) => i !== index),
    }));
  };

  const updatePrinciple = (index: number, patch: Partial<SitePrinciple>) => {
    setSiteConfig((prev) => ({
      ...prev,
      principles: prev.principles.map((p, i) => (i === index ? { ...p, ...patch } : p)),
    }));
  };

  const addPrinciple = () => {
    pushHistory();
    setSiteConfig((prev) => {
      if (prev.principles.length >= 4) return prev;
      return {
        ...prev,
        principles: [
          ...prev.principles,
          { title: 'Freshly Prepared', body: 'Cooked in small batches using locally sourced ingredients.' },
        ],
      };
    });
  };

  const removePrinciple = (index: number) => {
    pushHistory();
    setSiteConfig((prev) => ({
      ...prev,
      principles: prev.principles.filter((_, i) => i !== index),
    }));
  };

  const cleanSectionList = (list: HomeSectionBlock[]) =>
    list.map((sec) => ({
      ...sec,
      photos: (sec.photos ?? []).filter((p) => p.imageUrl.trim().length > 0),
      cards: (sec.cards ?? []).filter((c) => c.title.trim().length > 0),
      testimonials: (sec.testimonials ?? []).filter(
        (t) => t.author.trim().length > 0 && t.quote.trim().length > 0,
      ),
      faqs: (sec.faqs ?? []).filter(
        (f) => f.question.trim().length > 0 && f.answer.trim().length > 0,
      ),
    }));

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedCuisineTags = cuisineTagsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);
      const parsedMarquee = marqueeText
        .split(/\r?\n|,/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 8);
      const parsedStoryParagraphs = storyText
        .split(/\r?\n\s*\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 5);

      const cleanedHome = cleanSectionList(sections);
      const cleanedPages = (siteConfig.customPages ?? []).map((p) => ({
        ...p,
        slug: slugifyText(p.slug) || 'custom-page',
        title: p.title.trim() || 'Untitled Page',
        sections: cleanSectionList(p.sections),
      }));

      const highlightsSec = cleanedHome.find((s) => s.type === 'HIGHLIGHTS');
      const marqueeSec = cleanedHome.find((s) => s.type === 'MARQUEE');
      const specialsSec = cleanedHome.find((s) => s.type === 'SPECIALS');

      const nextSiteConfig: SiteConfig = {
        ...siteConfig,
        homeSections: cleanedHome,
        customPages: cleanedPages,
        customNavLinks: (siteConfig.customNavLinks ?? []).filter(
          (l) => l.label.trim() && l.href.trim(),
        ),
        customFooterLinks: (siteConfig.customFooterLinks ?? []).filter(
          (l) => l.label.trim() && l.href.trim(),
        ),
        showHighlights: highlightsSec ? highlightsSec.visible : siteConfig.showHighlights,
        showMarquee: marqueeSec ? marqueeSec.visible : siteConfig.showMarquee,
        showSpecials: specialsSec ? specialsSec.visible : siteConfig.showSpecials,
        cuisineTags: parsedCuisineTags,
        marqueeItems: parsedMarquee,
        storyParagraphs: parsedStoryParagraphs,
        highlights: siteConfig.highlights.filter((h) => h.title.trim().length > 0),
        principles: siteConfig.principles.filter((p) => p.title.trim().length > 0),
      };

      const updated = await apiFetch('/api/v1/admin/settings', {
        method: 'PUT',
        body: {
          themeTokens,
          siteConfig: nextSiteConfig,
          socialLinks: {
            instagram: socialLinks.instagram?.trim() || null,
            facebook: socialLinks.facebook?.trim() || null,
            tiktok: socialLinks.tiktok?.trim() || null,
          },
        },
        schema: AdminSettingsResponseSchema,
      });
      onSaved(updated);
      onFlash('Published website design, pages & blocks');
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  };

  const activePresetId =
    THEME_PRESETS.find(
      (p) =>
        p.tokens.canvas.toLowerCase() === themeTokens.canvas.toLowerCase() &&
        p.tokens.crimson.toLowerCase() === themeTokens.crimson.toLowerCase() &&
        p.tokens.ink.toLowerCase() === themeTokens.ink.toLowerCase(),
    )?.id ?? null;

  const { headingFont: effectiveHeadingFont, bodyFont: effectiveBodyFont } =
    resolveEffectiveFonts(siteConfig);

  const previewRadiusPx =
    siteConfig.cornerRadius === 'SHARP'
      ? '2px'
      : siteConfig.cornerRadius === 'ROUNDED'
        ? '12px'
        : '6px';
  const previewBtnRadiusPx =
    siteConfig.buttonStyle === 'PILL' ? '999px' : previewRadiusPx;
  const previewHeadingCss =
    HEADING_FONT_OPTIONS.find((f) => f.id === effectiveHeadingFont)?.cssVar ??
    'var(--font-fraunces), Georgia, serif';
  const previewBodyCss =
    BODY_FONT_OPTIONS.find((f) => f.id === effectiveBodyFont)?.cssVar ??
    'var(--font-jakarta), system-ui, sans-serif';

  const previewStyleVars = {
    '--canvas': themeTokens.canvas,
    '--linen': themeTokens.linen,
    '--white': themeTokens.white,
    '--crimson': themeTokens.crimson,
    '--crimson-d': themeTokens.crimsonDark,
    '--ink': themeTokens.ink,
    '--stone': themeTokens.stone,
    '--line': themeTokens.line,
    '--ui-radius': previewRadiusPx,
    '--serif': previewHeadingCss,
    '--sans': previewBodyCss,
    backgroundColor: themeTokens.canvas,
    color: themeTokens.ink,
    fontFamily: previewBodyCss,
  } as CSSProperties;

  const previewHeroTitle =
    siteConfig.heroTitle.trim() || `${settings.name} — Fresh from our kitchen`;
  const previewHeroSub = siteConfig.heroSubtitle.trim() || settings.tagline;
  const previewPrimaryCta = siteConfig.primaryCtaLabel.trim() || 'Order Online';
  const previewSecondaryCta = siteConfig.secondaryCtaLabel.trim() || 'Book a Table';
  const ann = siteConfig.announcement ?? {
    enabled: false,
    text: '',
    linkLabel: '',
    linkHref: '/menu',
    tone: 'ACCENT' as SiteSurfaceTone,
  };
  const livePageHref = activeCustomPage ? `/p/${activeCustomPage.slug}` : '/';

  const resolvePreviewSurface = (sec: HomeSectionBlock, fallbackBg: string) => {
    if (sec.surface === 'CANVAS') return { bg: themeTokens.canvas, fg: themeTokens.ink, dark: false };
    if (sec.surface === 'LINEN') return { bg: themeTokens.linen, fg: themeTokens.ink, dark: false };
    if (sec.surface === 'DARK') return { bg: themeTokens.ink, fg: '#fff', dark: true };
    if (sec.surface === 'ACCENT') return { bg: themeTokens.crimson, fg: '#fff', dark: true };
    return { bg: fallbackBg, fg: themeTokens.ink, dark: false };
  };

  return (
    <div className="grid gap-4">
      {/* Sticky Studio Top Bar */}
      <div className="studio-bar">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="h3" style={{ marginBottom: 0 }}>
              Website Studio
            </h2>
            <p className="text-[12px] text-stone mt-0.5">
              Pages, fonts, media library &amp; blocks — click any section in preview to edit.
            </p>
          </div>

          <label className="flex items-center gap-1.5 text-[12px] font-semibold text-ink bg-canvas border border-line rounded-[4px] px-2.5 py-1.5">
            <span className="text-stone">Editing:</span>
            <select
              value={activePageId}
              onChange={(e) => switchToPage(e.target.value)}
              className="bg-transparent font-semibold text-ink outline-none cursor-pointer"
            >
              <option value="home">Home Page (/)</option>
              {customPages.map((pg) => (
                <option key={pg.id} value={pg.id}>
                  {pg.title} (/p/{pg.slug}) {pg.published ? '' : '· Draft'}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="mini"
              style={{ height: 34, padding: '0 9px' }}
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo"
            >
              ↶ Undo
            </button>
            <button
              type="button"
              className="mini"
              style={{ height: 34, padding: '0 9px' }}
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo"
            >
              ↷ Redo
            </button>
          </div>

          <div className="seg sm" style={{ width: 'auto' }} aria-label="Preview viewport">
            {(
              [
                ['desktop', 'Desktop'],
                ['tablet', 'Tablet'],
                ['mobile', 'Mobile'],
              ] as const
            ).map(([vp, lbl]) => (
              <button
                key={vp}
                type="button"
                className={viewport === vp ? 'active' : ''}
                style={{ height: 34, padding: '0 10px', fontSize: 12.5 }}
                onClick={() => setViewport(vp)}
              >
                {lbl}
              </button>
            ))}
          </div>

          {isDirty && <span className="studio-dirty-pill">Unsaved changes</span>}
          <a
            href={livePageHref}
            target="_blank"
            rel="noreferrer"
            className="btn ghost sm"
            style={{ height: 34 }}
          >
            Open Live ↗
          </a>

          <button
            type="button"
            className="btn sm"
            style={{ height: 34 }}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Publishing…' : isDirty ? 'Save & Publish *' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Client-Friendly Quick Jump Strip */}
      <div className="studio-guide-strip" aria-label="Quick Studio navigation">
        <button
          type="button"
          className={`studio-step-pill${
            studioTab === 'sections' && selectedSection?.type === 'HERO' ? ' active' : ''
          }`}
          onClick={() => {
            setActivePageId('home');
            setStudioTab('sections');
            setSelectedSectionId(sections.find((s) => s.type === 'HERO')?.id ?? 'core-hero');
          }}
        >
          1. Hero, Video &amp; Search
        </button>
        <button
          type="button"
          className={`studio-step-pill${studioTab === 'pages' ? ' active' : ''}`}
          onClick={() => setStudioTab('pages')}
        >
          2. Custom Pages ({customPages.length})
        </button>
        <button
          type="button"
          className={`studio-step-pill${
            studioTab === 'sections' && selectedSection?.type !== 'HERO' ? ' active' : ''
          }`}
          onClick={() => setStudioTab('sections')}
        >
          3. Drag &amp; Drop Blocks
        </button>
        <button
          type="button"
          className={`studio-step-pill${studioTab === 'design' ? ' active' : ''}`}
          onClick={() => setStudioTab('design')}
        >
          4. Google Fonts &amp; Colours
        </button>
        <button
          type="button"
          className={`studio-step-pill${studioTab === 'header' ? ' active' : ''}`}
          onClick={() => setStudioTab('header')}
        >
          5. Top Bar &amp; Menus
        </button>
      </div>

      {/* Main Split-Screen Studio */}
      <div className="studio-grid">
        {/* LEFT: 5-Tab Editor Sidebar */}
        <div className="studio-sidebar">
          <div className="studio-tabs" role="tablist">
            {(
              [
                ['pages', 'Pages'],
                ['sections', 'Blocks'],
                ['header', 'Header & Nav'],
                ['design', 'Fonts & Look'],
                ['story', 'Story'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={studioTab === key}
                className={`studio-tab${studioTab === key ? ' active' : ''}`}
                onClick={() => setStudioTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* TAB 1: Pages Manager */}
          {studioTab === 'pages' && (
            <div className="studio-pane">
              <div className="grid gap-1.5">
                <span className="tk-lbl">Site Pages ({1 + customPages.length}/16)</span>
                <button
                  type="button"
                  onClick={() => switchToPage('home')}
                  className={`studio-sec-row text-left ${activePageId === 'home' ? 'active' : ''}`}
                >
                  <div>
                    <div className="text-[13px] font-semibold text-ink">Home Page</div>
                    <div className="text-[11px] text-stone">/ · Built-in storefront entry</div>
                  </div>
                  <span className="text-[11px] font-semibold text-ok">Live</span>
                </button>

                {customPages.map((pg) => (
                  <div
                    key={pg.id}
                    className={`studio-sec-row ${activePageId === pg.id ? 'active' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => switchToPage(pg.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-[13px] font-semibold text-ink truncate">{pg.title}</div>
                      <div className="text-[11px] text-stone truncate">
                        /p/{pg.slug} · {pg.sections.length} blocks
                      </div>
                    </button>
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-[3px] border ${
                        pg.published
                          ? 'text-ok border-ok/30 bg-white'
                          : 'text-stone border-line bg-canvas'
                      }`}
                    >
                      {pg.published ? 'Live' : 'Draft'}
                    </span>
                  </div>
                ))}
              </div>

              {/* Add Page Starter Templates */}
              <div className="p-2.5 rounded-[6px] border border-line bg-canvas grid gap-1.5">
                <span className="text-[11.5px] font-semibold text-ink">
                  + Create New Page ({customPages.length}/15 custom pages)
                </span>
                <div className="grid gap-1.5">
                  {PAGE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={customPages.length >= 15}
                      onClick={() => addPageFromTemplate(tpl.id)}
                      className="p-2 rounded-[4px] border border-line bg-white hover:border-ink text-left flex items-center justify-between gap-2 disabled:opacity-50"
                    >
                      <div>
                        <div className="text-[12.5px] font-semibold text-ink">+ {tpl.label}</div>
                        <div className="text-[11px] text-stone">{tpl.desc}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Selected Custom Page Inspector */}
              {activeCustomPage && (
                <div className="pt-3 border-t border-line grid gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-crimson">
                      Page Settings
                    </span>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        className="btn ghost sm"
                        style={{ height: 28, fontSize: 11.5 }}
                        onClick={() => setStudioTab('sections')}
                      >
                        Edit Blocks →
                      </button>
                      <button
                        type="button"
                        className="mini text-crimson"
                        style={{ height: 28 }}
                        onClick={() => deleteCustomPage(activeCustomPage.id)}
                      >
                        Delete Page
                      </button>
                    </div>
                  </div>

                  <label className="field">
                    <span>Page Title</span>
                    <input
                      maxLength={120}
                      value={activeCustomPage.title}
                      onChange={(e) =>
                        updateCustomPage(activeCustomPage.id, { title: e.target.value })
                      }
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="field">
                      <span>URL Slug (/p/…)</span>
                      <input
                        maxLength={60}
                        value={activeCustomPage.slug}
                        onChange={(e) =>
                          updateCustomPage(activeCustomPage.id, {
                            slug: slugifyText(e.target.value),
                          })
                        }
                        placeholder="catering"
                      />
                    </label>
                    <label className="field">
                      <span>Menu Link Label</span>
                      <input
                        maxLength={40}
                        value={activeCustomPage.navLabel}
                        onChange={(e) =>
                          updateCustomPage(activeCustomPage.id, { navLabel: e.target.value })
                        }
                        placeholder={activeCustomPage.title}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[12px] p-2 rounded-[4px] border border-line bg-canvas">
                    <label className="flex items-center gap-1.5 font-medium">
                      <input
                        type="checkbox"
                        checked={activeCustomPage.published}
                        onChange={(e) =>
                          updateCustomPage(activeCustomPage.id, { published: e.target.checked })
                        }
                      />
                      <span>Published</span>
                    </label>
                    <label className="flex items-center gap-1.5 font-medium">
                      <input
                        type="checkbox"
                        checked={activeCustomPage.showInNav}
                        onChange={(e) =>
                          updateCustomPage(activeCustomPage.id, { showInNav: e.target.checked })
                        }
                      />
                      <span>In Header</span>
                    </label>
                    <label className="flex items-center gap-1.5 font-medium">
                      <input
                        type="checkbox"
                        checked={activeCustomPage.showInFooter}
                        onChange={(e) =>
                          updateCustomPage(activeCustomPage.id, {
                            showInFooter: e.target.checked,
                          })
                        }
                      />
                      <span>In Footer</span>
                    </label>
                  </div>

                  <StudioImageField
                    label="Page Banner Photo (optional)"
                    value={activeCustomPage.heroImageUrl}
                    uploading={uploadingKey === `pagehero-${activeCustomPage.id}`}
                    mediaConfigured={mediaConfigured}
                    maxDim={1600}
                    onChange={(next) =>
                      updateCustomPage(activeCustomPage.id, { heroImageUrl: next })
                    }
                    onUploadStart={() => setUploadingKey(`pagehero-${activeCustomPage.id}`)}
                    onUploadEnd={() => setUploadingKey(null)}
                    onFlash={onFlash}
                    onError={onError}
                  />

                  <label className="field">
                    <span>Eyebrow</span>
                    <input
                      maxLength={60}
                      value={activeCustomPage.eyebrow}
                      onChange={(e) =>
                        updateCustomPage(activeCustomPage.id, { eyebrow: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>Banner Subtitle</span>
                    <textarea
                      rows={2}
                      maxLength={320}
                      value={activeCustomPage.subtitle}
                      onChange={(e) =>
                        updateCustomPage(activeCustomPage.id, { subtitle: e.target.value })
                      }
                    />
                  </label>
                  <label className="field">
                    <span>SEO Meta Description</span>
                    <input
                      maxLength={240}
                      value={activeCustomPage.seoDescription}
                      onChange={(e) =>
                        updateCustomPage(activeCustomPage.id, { seoDescription: e.target.value })
                      }
                      placeholder="Short search-engine summary"
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Sections & Block Inspector (for active Home or Custom Page) */}
          {studioTab === 'sections' && (
            <div className="studio-pane">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-stone">
                  {activeCustomPage ? `${activeCustomPage.title} blocks` : 'Homepage blocks'} (
                  {currentSections.filter((s) => s.visible).length} visible)
                </span>
                <button
                  type="button"
                  className="btn dark sm"
                  style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                  disabled={currentSections.length >= 20}
                  onClick={() => setAddBlockOpen((v) => !v)}
                >
                  {addBlockOpen ? 'Close' : '+ Add Block'}
                </button>
              </div>

              {addBlockOpen && (
                <div className="p-2.5 rounded-[6px] border border-line bg-canvas grid gap-1.5">
                  <span className="text-[11px] font-semibold text-stone">
                    Insert WordPress-style content block
                  </span>
                  {CUSTOM_BLOCK_PALETTE.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => addCustomSection(item.type)}
                      className="p-2 rounded-[4px] border border-line bg-white hover:border-ink text-left flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[12.5px] text-ink">{item.label}</span>
                      <span className="text-[11px] text-stone truncate">{item.desc}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Ordered Drag & Drop Block Stack */}
              <div className="grid gap-1.5">
                {currentSections.map((sec, idx) => {
                  const meta = SECTION_LABELS[sec.type];
                  const isSelected = selectedSection?.id === sec.id;
                  const canDelete = Boolean(meta.custom || activeCustomPage);
                  return (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={(e) => {
                        setDraggingSectionId(sec.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (draggingSectionId && draggingSectionId !== sec.id) {
                          setDragOverSectionId(sec.id);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverSectionId === sec.id) setDragOverSectionId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggingSectionId) reorderSections(draggingSectionId, sec.id);
                        setDraggingSectionId(null);
                        setDragOverSectionId(null);
                      }}
                      onDragEnd={() => {
                        setDraggingSectionId(null);
                        setDragOverSectionId(null);
                      }}
                      className={`studio-sec-row${isSelected ? ' active' : ''}${
                        !sec.visible ? ' is-hidden' : ''
                      }${dragOverSectionId === sec.id ? ' studio-drop-over' : ''}`}
                    >
                      <span className="studio-drag-handle" title="Drag block to reorder">
                        ⋮⋮
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedSectionId(sec.id)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <div className="text-[13px] font-semibold text-ink truncate">
                          {sec.title.trim() || meta.title}
                        </div>
                        <div className="text-[11px] text-stone truncate">{meta.subtitle}</div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          className="mini"
                          style={{ height: 26, padding: '0 6px' }}
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, -1)}
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mini"
                          style={{ height: 26, padding: '0 6px' }}
                          disabled={idx === currentSections.length - 1}
                          onClick={() => moveSection(idx, 1)}
                          title="Move down"
                        >
                          ↓
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            className="mini"
                            style={{ height: 26, padding: '0 6px' }}
                            disabled={currentSections.length >= 20}
                            onClick={() => duplicateSection(sec)}
                            title="Duplicate block"
                          >
                            Dup
                          </button>
                        )}
                        <button
                          type="button"
                          className="mini"
                          style={{
                            height: 26,
                            padding: '0 7px',
                            color: sec.visible ? 'var(--ok)' : 'var(--stone)',
                          }}
                          onClick={() => updateSection(sec.id, { visible: !sec.visible })}
                        >
                          {sec.visible ? 'Shown' : 'Hidden'}
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            className="mini text-crimson"
                            style={{ height: 26, padding: '0 6px' }}
                            onClick={() => removeCustomSection(sec.id)}
                            title="Delete block"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Block Inspector */}
              {selectedSection && (
                <div className="pt-3 border-t border-line grid gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold uppercase tracking-[0.08em] text-crimson">
                      Editing: {SECTION_LABELS[selectedSection.type].title}
                    </span>
                    <button
                      type="button"
                      className="mini"
                      onClick={() =>
                        updateSection(selectedSection.id, { visible: !selectedSection.visible })
                      }
                    >
                      {selectedSection.visible ? 'Hide block' : 'Show block'}
                    </button>
                  </div>

                  {/* Built-in Dynamic Home Hero Studio */}
                  {selectedSection.type === 'HERO' && (
                    <AdminHeroBuilder
                      restaurantName={settings.name}
                      tagline={settings.tagline}
                      siteConfig={siteConfig}
                      mediaConfigured={mediaConfigured}
                      uploadingKey={uploadingKey}
                      setUploadingKey={setUploadingKey}
                      selectedElementId={selectedHeroElId}
                      onSelectElement={setSelectedHeroElId}
                      onChangeSiteConfig={setSiteConfig}
                      onPushHistory={pushHistory}
                      onFlash={onFlash}
                      onError={onError}
                    />
                  )}

                  {selectedSection.type === 'HIGHLIGHTS' && (
                    <div className="grid gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] text-stone">
                          Highlight cards ({siteConfig.highlights.length}/4)
                        </span>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={siteConfig.highlights.length >= 4}
                          onClick={addHighlight}
                        >
                          + Add Card
                        </button>
                      </div>
                      {siteConfig.highlights.length === 0 ? (
                        <p className="text-[12px] text-stone">
                          Using default kitchen highlights. Click + Add Card to customize.
                        </p>
                      ) : (
                        siteConfig.highlights.map((card, idx) => (
                          <div
                            key={idx}
                            className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11.5px] font-semibold text-ink">
                                Card #{idx + 1}
                              </span>
                              <div className="flex gap-1">
                                <button
                                  type="button"
                                  className="mini"
                                  disabled={idx === 0}
                                  onClick={() => moveHighlight(idx, -1)}
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  className="mini"
                                  disabled={idx === siteConfig.highlights.length - 1}
                                  onClick={() => moveHighlight(idx, 1)}
                                >
                                  ↓
                                </button>
                                <button
                                  type="button"
                                  className="mini text-crimson"
                                  onClick={() => removeHighlight(idx)}
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                            <div className="grid2">
                              <label className="field">
                                <span>Eyebrow</span>
                                <input
                                  maxLength={24}
                                  value={card.eyebrow}
                                  onChange={(e) =>
                                    updateHighlight(idx, { eyebrow: e.target.value })
                                  }
                                />
                              </label>
                              <label className="field">
                                <span>Title</span>
                                <input
                                  maxLength={60}
                                  value={card.title}
                                  onChange={(e) => updateHighlight(idx, { title: e.target.value })}
                                />
                              </label>
                            </div>
                            <label className="field">
                              <span>Subtitle</span>
                              <input
                                maxLength={180}
                                value={card.subtitle}
                                onChange={(e) =>
                                  updateHighlight(idx, { subtitle: e.target.value })
                                }
                              />
                            </label>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {selectedSection.type === 'MARQUEE' && (
                    <label className="field">
                      <span>Scrolling Marquee Items (one per line, max 8)</span>
                      <textarea
                        rows={4}
                        value={marqueeText}
                        onChange={(e) => setMarqueeText(e.target.value)}
                      />
                    </label>
                  )}

                  {selectedSection.type === 'SPECIALS' && (
                    <div className="grid gap-2.5">
                      <label className="field">
                        <span>Section Eyebrow (optional)</span>
                        <input
                          maxLength={80}
                          value={selectedSection.eyebrow}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { eyebrow: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Section Title (optional)</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      <label className="flex items-center gap-2 text-[13px] font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={siteConfig.showSpecials}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({
                              ...prev,
                              showSpecials: e.target.checked,
                            }))
                          }
                        />
                        <span>Show featured specials cards</span>
                      </label>
                      <label className="flex items-center gap-2 text-[13px] font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={siteConfig.showCategoriesStrip}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({
                              ...prev,
                              showCategoriesStrip: e.target.checked,
                            }))
                          }
                        />
                        <span>Show quick category pills strip</span>
                      </label>
                    </div>
                  )}

                  {(selectedSection.type === 'OFFERS' ||
                    selectedSection.type === 'BOOKING_CALLOUT') && (
                    <div className="grid gap-2.5">
                      {selectedSection.type === 'OFFERS' && (
                        <label className="field">
                          <span>Eyebrow override (optional)</span>
                          <input
                            maxLength={80}
                            value={selectedSection.eyebrow}
                            onChange={(e) =>
                              updateSection(selectedSection.id, { eyebrow: e.target.value })
                            }
                          />
                        </label>
                      )}
                      <label className="field">
                        <span>Heading override (optional)</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      {selectedSection.type === 'BOOKING_CALLOUT' && (
                        <label className="field">
                          <span>Subtitle override (optional)</span>
                          <input
                            maxLength={320}
                            value={selectedSection.subtitle}
                            onChange={(e) =>
                              updateSection(selectedSection.id, { subtitle: e.target.value })
                            }
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {selectedSection.type === 'STORY' && (
                    <div className="grid gap-2.5">
                      <label className="flex items-center gap-2 text-[13px] font-medium text-ink">
                        <input
                          type="checkbox"
                          checked={siteConfig.showStatsRow}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({
                              ...prev,
                              showStatsRow: e.target.checked,
                            }))
                          }
                        />
                        <span>Show kitchen numbers strip (Dishes / Tables)</span>
                      </label>
                      <button
                        type="button"
                        className="btn ghost sm"
                        onClick={() => setStudioTab('story')}
                      >
                        Edit full Story text &amp; photos →
                      </button>
                    </div>
                  )}

                  {/* Custom WordPress-style Blocks (9 block types) */}
                  {SECTION_LABELS[selectedSection.type].custom && (
                    <AdminCustomBlockInspector
                      section={selectedSection}
                      mediaConfigured={mediaConfigured}
                      uploadingKey={uploadingKey}
                      setUploadingKey={setUploadingKey}
                      onUpdate={(patch) => updateSection(selectedSection.id, patch)}
                      onFlash={onFlash}
                      onError={onError}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Header, Custom Nav Links, Announcement & Brand */}
          {studioTab === 'header' && (
            <div className="studio-pane">
              <div className="p-3 rounded-[6px] border border-line bg-canvas grid gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-semibold text-ink">
                    Top Announcement Bar
                  </span>
                  <label className="flex items-center gap-2 text-[12.5px] font-medium">
                    <input
                      type="checkbox"
                      checked={ann.enabled}
                      onChange={(e) =>
                        setSiteConfig((prev) => ({
                          ...prev,
                          announcement: { ...ann, enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>Show</span>
                  </label>
                </div>

                <div>
                  <span className="tk-lbl">Bar colour</span>
                  <div className="seg sm">
                    {(['ACCENT', 'DARK', 'LIGHT'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={ann.tone === t ? 'active' : ''}
                        onClick={() =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            announcement: { ...ann, tone: t },
                          }))
                        }
                      >
                        {t === 'ACCENT' ? 'Accent' : t === 'DARK' ? 'Dark' : 'Light'}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="field">
                  <span>Announcement Message</span>
                  <input
                    maxLength={160}
                    value={ann.text}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({
                        ...prev,
                        announcement: { ...ann, text: e.target.value },
                      }))
                    }
                    placeholder="e.g. Free delivery over £25 tonight · Code SAVE10"
                  />
                </label>

                <div className="grid2">
                  <label className="field">
                    <span>Link Text</span>
                    <input
                      maxLength={40}
                      value={ann.linkLabel}
                      onChange={(e) =>
                        setSiteConfig((prev) => ({
                          ...prev,
                          announcement: { ...ann, linkLabel: e.target.value },
                        }))
                      }
                      placeholder="Order now"
                    />
                  </label>
                  <label className="field">
                    <span>Link Destination</span>
                    <input
                      maxLength={300}
                      value={ann.linkHref}
                      onChange={(e) =>
                        setSiteConfig((prev) => ({
                          ...prev,
                          announcement: { ...ann, linkHref: e.target.value },
                        }))
                      }
                      placeholder="/menu"
                    />
                  </label>
                </div>
              </div>

              <div>
                <span className="tk-lbl">Navigation Header Style</span>
                <div className="seg sm">
                  {(
                    [
                      ['LIGHT', 'Light Header'],
                      ['DARK', 'Dark Header'],
                    ] as Array<[SiteHeaderStyle, string]>
                  ).map(([styleKey, lbl]) => (
                    <button
                      key={styleKey}
                      type="button"
                      className={(siteConfig.headerStyle ?? 'LIGHT') === styleKey ? 'active' : ''}
                      onClick={() =>
                        setSiteConfig((prev) => ({ ...prev, headerStyle: styleKey }))
                      }
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Header Nav Links */}
              <div className="grid gap-2 pt-2 border-t border-line">
                <div className="flex items-center justify-between gap-2">
                  <span className="tk-lbl" style={{ marginBottom: 0 }}>
                    Custom Header Menu Links ({(siteConfig.customNavLinks ?? []).length}/6)
                  </span>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={(siteConfig.customNavLinks ?? []).length >= 6}
                    onClick={() =>
                      setSiteConfig((prev) => ({
                        ...prev,
                        customNavLinks: [
                          ...(prev.customNavLinks ?? []),
                          { label: 'Catering', href: '/p/catering', newTab: false },
                        ],
                      }))
                    }
                  >
                    + Add Link
                  </button>
                </div>
                {(siteConfig.customNavLinks ?? []).map((lnk, idx) => (
                  <div key={idx} className="p-2 rounded-[4px] border border-line bg-canvas grid gap-1.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        maxLength={40}
                        value={lnk.label}
                        placeholder="Label"
                        onChange={(e) =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customNavLinks: (prev.customNavLinks ?? []).map((x, i) =>
                              i === idx ? { ...x, label: e.target.value } : x,
                            ),
                          }))
                        }
                      />
                      <input
                        maxLength={300}
                        value={lnk.href}
                        placeholder="/p/catering or https://…"
                        onChange={(e) =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customNavLinks: (prev.customNavLinks ?? []).map((x, i) =>
                              i === idx ? { ...x, href: e.target.value } : x,
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11.5px]">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={lnk.newTab}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({
                              ...prev,
                              customNavLinks: (prev.customNavLinks ?? []).map((x, i) =>
                                i === idx ? { ...x, newTab: e.target.checked } : x,
                              ),
                            }))
                          }
                        />
                        <span>Open in new tab</span>
                      </label>
                      <button
                        type="button"
                        className="mini text-crimson"
                        onClick={() =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customNavLinks: (prev.customNavLinks ?? []).filter((_, i) => i !== idx),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Custom Footer Links */}
              <div className="grid gap-2 pt-2 border-t border-line">
                <div className="flex items-center justify-between gap-2">
                  <span className="tk-lbl" style={{ marginBottom: 0 }}>
                    Custom Footer Links ({(siteConfig.customFooterLinks ?? []).length}/6)
                  </span>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={(siteConfig.customFooterLinks ?? []).length >= 6}
                    onClick={() =>
                      setSiteConfig((prev) => ({
                        ...prev,
                        customFooterLinks: [
                          ...(prev.customFooterLinks ?? []),
                          { label: 'Allergens Guide', href: '/p/halal-allergens', newTab: false },
                        ],
                      }))
                    }
                  >
                    + Add Link
                  </button>
                </div>
                {(siteConfig.customFooterLinks ?? []).map((lnk, idx) => (
                  <div key={idx} className="p-2 rounded-[4px] border border-line bg-canvas grid gap-1.5">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        maxLength={40}
                        value={lnk.label}
                        placeholder="Label"
                        onChange={(e) =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customFooterLinks: (prev.customFooterLinks ?? []).map((x, i) =>
                              i === idx ? { ...x, label: e.target.value } : x,
                            ),
                          }))
                        }
                      />
                      <input
                        maxLength={300}
                        value={lnk.href}
                        placeholder="/privacy or https://…"
                        onChange={(e) =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customFooterLinks: (prev.customFooterLinks ?? []).map((x, i) =>
                              i === idx ? { ...x, href: e.target.value } : x,
                            ),
                          }))
                        }
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        className="mini text-crimson"
                        onClick={() =>
                          setSiteConfig((prev) => ({
                            ...prev,
                            customFooterLinks: (prev.customFooterLinks ?? []).filter(
                              (_, i) => i !== idx,
                            ),
                          }))
                        }
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <StudioImageField
                label="Brand Logo Image"
                hint="Square PNG/SVG/WebP shown in navbar, footer & staff bar"
                value={siteConfig.logoUrl}
                uploading={uploadingKey === 'logo'}
                mediaConfigured={mediaConfigured}
                maxDim={512}
                onChange={(next) => setSiteConfig((prev) => ({ ...prev, logoUrl: next }))}
                onUploadStart={() => setUploadingKey('logo')}
                onUploadEnd={() => setUploadingKey(null)}
                onFlash={onFlash}
                onError={onError}
              />

              <label className="field">
                <span>Cuisine Tags (comma-separated, SEO)</span>
                <input
                  value={cuisineTagsText}
                  onChange={(e) => setCuisineTagsText(e.target.value)}
                  placeholder="Nepalese, Momo, Street Food, Grill"
                />
              </label>

              <label className="field">
                <span>Footer Brand Summary</span>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={siteConfig.footerBlurb}
                  onChange={(e) =>
                    setSiteConfig((prev) => ({ ...prev, footerBlurb: e.target.value }))
                  }
                  placeholder={settings.tagline}
                />
              </label>

              <div className="grid gap-2 pt-2 border-t border-line">
                <span className="tk-lbl">Social Media Links</span>
                <label className="field">
                  <span>Instagram URL</span>
                  <input
                    type="url"
                    value={socialLinks.instagram ?? ''}
                    onChange={(e) =>
                      setSocialLinks((p) => ({ ...p, instagram: e.target.value || null }))
                    }
                    placeholder="https://instagram.com/yourhandle"
                  />
                </label>
                <label className="field">
                  <span>Facebook URL</span>
                  <input
                    type="url"
                    value={socialLinks.facebook ?? ''}
                    onChange={(e) =>
                      setSocialLinks((p) => ({ ...p, facebook: e.target.value || null }))
                    }
                    placeholder="https://facebook.com/yourpage"
                  />
                </label>
                <label className="field">
                  <span>TikTok URL</span>
                  <input
                    type="url"
                    value={socialLinks.tiktok ?? ''}
                    onChange={(e) =>
                      setSocialLinks((p) => ({ ...p, tiktok: e.target.value || null }))
                    }
                    placeholder="https://tiktok.com/@yourhandle"
                  />
                </label>
              </div>
            </div>
          )}

          {/* TAB 4: Independent Heading & Body Google Fonts, Buttons, Colours */}
          {studioTab === 'design' && (
            <div className="studio-pane">
              <div>
                <span className="tk-lbl">1-Click Starter Style Looks</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {STARTER_STYLE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        pushHistory();
                        setSiteConfig((prev) => ({ ...prev, ...preset.patch }));
                        onFlash(`Applied "${preset.name}" style look`);
                      }}
                      className="p-2 rounded-[4px] border border-line bg-white hover:border-ink text-left"
                    >
                      <div className="text-[12px] font-semibold text-ink">{preset.name}</div>
                      <div className="text-[10.5px] text-stone mt-0.5">{preset.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Heading Font Family (Google Fonts)</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {HEADING_FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        setSiteConfig((prev) => ({ ...prev, headingFont: f.id }))
                      }
                      className={`p-2 rounded-[4px] border text-left transition-colors ${
                        effectiveHeadingFont === f.id
                          ? 'border-crimson bg-canvas'
                          : 'border-line bg-white hover:border-ink'
                      }`}
                    >
                      <div className="text-[14px] font-semibold text-ink" style={{ fontFamily: f.cssVar }}>
                        {f.name}
                      </div>
                      <div className="text-[10.5px] text-stone">{f.tag}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Body Font Family</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {BODY_FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        setSiteConfig((prev) => ({ ...prev, bodyFont: f.id }))
                      }
                      className={`p-2 rounded-[4px] border text-left transition-colors ${
                        effectiveBodyFont === f.id
                          ? 'border-crimson bg-canvas'
                          : 'border-line bg-white hover:border-ink'
                      }`}
                    >
                      <div className="text-[12.5px] font-semibold text-ink" style={{ fontFamily: f.cssVar }}>
                        {f.name}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Typography Size Scale</span>
                <div className="seg sm">
                  {SCALE_OPTIONS.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      className={(siteConfig.typeScale ?? 'STANDARD') === s.id ? 'active' : ''}
                      onClick={() => setSiteConfig((prev) => ({ ...prev, typeScale: s.id }))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Button Shape Style</span>
                <div className="seg sm">
                  {BUTTON_OPTIONS.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className={(siteConfig.buttonStyle ?? 'SOLID') === b.id ? 'active' : ''}
                      onClick={() => setSiteConfig((prev) => ({ ...prev, buttonStyle: b.id }))}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Card &amp; Block Corner Radius</span>
                <div className="seg sm">
                  {RADIUS_OPTIONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={(siteConfig.cornerRadius ?? 'SOFT') === r.id ? 'active' : ''}
                      onClick={() =>
                        setSiteConfig((prev) => ({ ...prev, cornerRadius: r.id }))
                      }
                    >
                      {r.label} ({r.px})
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Curated Colour Palettes</span>
                <div className="grid grid-cols-2 gap-2">
                  {THEME_PRESETS.map((preset) => {
                    const isActive = activePresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          pushHistory();
                          setThemeTokens({ ...preset.tokens });
                        }}
                        className={`p-2.5 rounded-[4px] border text-left grid gap-1.5 transition-colors ${
                          isActive
                            ? 'border-crimson bg-canvas'
                            : 'border-line bg-white hover:border-ink'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          {[
                            preset.tokens.canvas,
                            preset.tokens.linen,
                            preset.tokens.crimson,
                            preset.tokens.ink,
                          ].map((hex, i) => (
                            <span
                              key={i}
                              className="w-4 h-4 rounded-[2px] border border-black/10"
                              style={{ background: hex }}
                            />
                          ))}
                        </div>
                        <b className="text-[12.5px] text-ink">{preset.name}</b>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-line">
                {TOKEN_FIELDS.map(({ key, label }) => (
                  <label
                    key={key}
                    className="flex items-center justify-between gap-2 p-2 rounded-[4px] border border-line bg-canvas text-[12px]"
                  >
                    <span className="font-semibold text-ink">{label}</span>
                    <input
                      type="color"
                      aria-label={label}
                      value={themeTokens[key]}
                      onChange={(e) =>
                        setThemeTokens((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      className="w-7 h-7 rounded-[3px] border border-line cursor-pointer bg-transparent p-0"
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: Full Story Page & Principles */}
          {studioTab === 'story' && (
            <div className="studio-pane">
              <div className="grid2">
                <label className="field">
                  <span>Story Eyebrow</span>
                  <input
                    maxLength={80}
                    value={siteConfig.storyEyebrow}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({ ...prev, storyEyebrow: e.target.value }))
                    }
                    placeholder="Default: Our story"
                  />
                </label>
                <label className="field">
                  <span>Story Heading</span>
                  <input
                    maxLength={140}
                    value={siteConfig.storyTitle}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({ ...prev, storyTitle: e.target.value }))
                    }
                    placeholder="Kitchen heritage heading"
                  />
                </label>
              </div>

              <label className="field">
                <span>Story Paragraphs (separate with a blank line)</span>
                <textarea
                  rows={5}
                  value={storyText}
                  onChange={(e) => setStoryText(e.target.value)}
                  placeholder="Write your kitchen story…"
                />
              </label>

              <StudioImageField
                label="Story Photo 1 (Tall)"
                value={siteConfig.storyImage1Url}
                uploading={uploadingKey === 'story1'}
                mediaConfigured={mediaConfigured}
                maxDim={1200}
                onChange={(next) =>
                  setSiteConfig((prev) => ({ ...prev, storyImage1Url: next }))
                }
                onUploadStart={() => setUploadingKey('story1')}
                onUploadEnd={() => setUploadingKey(null)}
                onFlash={onFlash}
                onError={onError}
              />

              <StudioImageField
                label="Story Photo 2 (Square)"
                value={siteConfig.storyImage2Url}
                uploading={uploadingKey === 'story2'}
                mediaConfigured={mediaConfigured}
                maxDim={900}
                onChange={(next) =>
                  setSiteConfig((prev) => ({ ...prev, storyImage2Url: next }))
                }
                onUploadStart={() => setUploadingKey('story2')}
                onUploadEnd={() => setUploadingKey(null)}
                onFlash={onFlash}
                onError={onError}
              />

              <div className="pt-3 border-t border-line grid gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-stone">
                    Kitchen Principles ({siteConfig.principles.length}/4)
                  </span>
                  <button
                    type="button"
                    className="btn ghost sm"
                    disabled={siteConfig.principles.length >= 4}
                    onClick={addPrinciple}
                  >
                    + Add Principle
                  </button>
                </div>
                <label className="field">
                  <span>Principles Title</span>
                  <input
                    maxLength={120}
                    value={siteConfig.principlesTitle}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({ ...prev, principlesTitle: e.target.value }))
                    }
                    placeholder="Default: How we cook"
                  />
                </label>
                <label className="field">
                  <span>Principles Lead</span>
                  <input
                    maxLength={300}
                    value={siteConfig.principlesLead}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({ ...prev, principlesLead: e.target.value }))
                    }
                    placeholder="Short summary"
                  />
                </label>
                {siteConfig.principles.map((p, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-semibold text-ink">
                        Principle #{idx + 1}
                      </span>
                      <button
                        type="button"
                        className="mini text-crimson"
                        onClick={() => removePrinciple(idx)}
                      >
                        Remove
                      </button>
                    </div>
                    <label className="field">
                      <span>Title</span>
                      <input
                        maxLength={80}
                        value={p.title}
                        onChange={(e) => updatePrinciple(idx, { title: e.target.value })}
                      />
                    </label>
                    <label className="field">
                      <span>Explanation</span>
                      <input
                        maxLength={360}
                        value={p.body}
                        onChange={(e) => updatePrinciple(idx, { body: e.target.value })}
                      />
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Interactive Live Website Preview */}
        <div className="studio-preview-wrap">
          <div className="studio-preview-head">
            <span className="text-[12px] font-semibold text-ink">
              Live Preview ·{' '}
              <span className="text-stone font-normal">
                {activeCustomPage ? `/p/${activeCustomPage.slug}` : 'Home (/)'} ·{' '}
                {viewport === 'desktop' ? 'Desktop' : viewport === 'tablet' ? 'Tablet (768px)' : 'Mobile (390px)'}
              </span>
            </span>
            <span className="text-[11.5px] text-stone">Click any block to inspect &amp; edit</span>
          </div>

          <div className="studio-preview-stage">
            <div
              data-hfont={effectiveHeadingFont}
              data-bfont={effectiveBodyFont}
              data-scale={siteConfig.typeScale ?? 'STANDARD'}
              data-btn={siteConfig.buttonStyle ?? 'SOLID'}
              data-radius={siteConfig.cornerRadius ?? 'SOFT'}
              className={`studio-frame${
                viewport === 'tablet'
                  ? ' is-tablet'
                  : viewport === 'mobile'
                    ? ' is-mobile'
                    : ''
              }`}
              style={previewStyleVars}
            >
              {/* Announcement Bar Preview */}
              {ann.enabled && ann.text.trim() && (
                <button
                  type="button"
                  onClick={() => setStudioTab('header')}
                  className="w-full py-2 px-4 text-center text-[12px] font-medium block"
                  style={{
                    background:
                      ann.tone === 'DARK'
                        ? themeTokens.ink
                        : ann.tone === 'LIGHT'
                          ? themeTokens.linen
                          : themeTokens.crimson,
                    color: ann.tone === 'LIGHT' ? themeTokens.ink : '#fff',
                  }}
                >
                  {ann.text}{' '}
                  {ann.linkLabel.trim() && (
                    <span className="underline ml-1 font-semibold">{ann.linkLabel} →</span>
                  )}
                </button>
              )}

              {/* Navbar Preview */}
              <button
                type="button"
                onClick={() => setStudioTab('header')}
                className="w-full px-4 py-3 border-b flex items-center justify-between gap-3 text-left"
                style={{
                  background:
                    siteConfig.headerStyle === 'DARK' ? themeTokens.ink : themeTokens.canvas,
                  color: siteConfig.headerStyle === 'DARK' ? '#fff' : themeTokens.ink,
                  borderColor: themeTokens.line,
                }}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo
                    className="w-8 h-8 shrink-0"
                    inverted={siteConfig.headerStyle === 'DARK'}
                    logoUrl={siteConfig.logoUrl}
                    alt={settings.name}
                  />
                  <div className="min-w-0">
                    <div className="text-[12px] font-bold tracking-[0.06em] uppercase truncate">
                      {settings.name}
                    </div>
                    <div
                      className="text-[10px] truncate"
                      style={{
                        color:
                          siteConfig.headerStyle === 'DARK' ? '#D9D3C8' : themeTokens.stone,
                      }}
                    >
                      {settings.tagline}
                    </div>
                  </div>
                </div>
                {viewport !== 'mobile' && (
                  <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold">
                    <span>Home</span>
                    <span>Menu</span>
                    <span>Book</span>
                    {customPages
                      .filter((p) => p.published && p.showInNav)
                      .slice(0, 3)
                      .map((p) => (
                        <span key={p.id}>{p.navLabel.trim() || p.title}</span>
                      ))}
                    {(siteConfig.customNavLinks ?? []).slice(0, 2).map((l, idx) => (
                      <span key={idx}>{l.label}</span>
                    ))}
                  </div>
                )}
              </button>

              {/* Custom Page Top Banner Preview */}
              {activeCustomPage && (
                <button
                  type="button"
                  onClick={() => setStudioTab('pages')}
                  className="w-full text-left p-6 border-b relative overflow-hidden"
                  style={{
                    background: activeCustomPage.heroImageUrl ? themeTokens.ink : themeTokens.linen,
                    color: activeCustomPage.heroImageUrl ? '#fff' : themeTokens.ink,
                    borderColor: themeTokens.line,
                  }}
                >
                  {activeCustomPage.heroImageUrl && (
                    <img
                      src={activeCustomPage.heroImageUrl}
                      alt={activeCustomPage.title}
                      className="absolute inset-0 w-full h-full object-cover opacity-45"
                    />
                  )}
                  <div className="relative z-10">
                    {activeCustomPage.eyebrow.trim() && (
                      <div
                        className="text-[10px] font-bold uppercase tracking-[0.12em]"
                        style={{
                          color: activeCustomPage.heroImageUrl ? '#F5E6CC' : themeTokens.crimson,
                        }}
                      >
                        {activeCustomPage.eyebrow}
                      </div>
                    )}
                    <div
                      className="font-semibold mt-1"
                      style={{
                        fontFamily: previewHeadingCss,
                        fontSize: viewport === 'mobile' ? 22 : 28,
                      }}
                    >
                      {activeCustomPage.title}
                    </div>
                    {activeCustomPage.subtitle.trim() && (
                      <p className="text-[12px] opacity-85 mt-1">{activeCustomPage.subtitle}</p>
                    )}
                  </div>
                </button>
              )}

              {/* Live Sections Stack */}
              <div>
                {currentSections.map((sec) => {
                  if (!sec.visible) return null;
                  const isSel = selectedSection?.id === sec.id;
                  const selectMe = () => {
                    setStudioTab('sections');
                    setSelectedSectionId(sec.id);
                  };
                  const surf = resolvePreviewSurface(sec, themeTokens.canvas);

                  return (
                    <div
                      key={sec.id}
                      role="button"
                      tabIndex={0}
                      onClick={selectMe}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectMe();
                        }
                      }}
                      className={`studio-prev-block${isSel ? ' is-selected' : ''}`}
                    >
                      {sec.type === 'HERO' && (() => {
                        const hc = HeroConfigSchema.parse(siteConfig.heroConfig ?? {});
                        const heroEls =
                          hc.elements.length > 0
                            ? hc.elements
                            : getDefaultHeroElements(siteConfig.layoutMode);
                        const isLightHero =
                          siteConfig.layoutMode === 'SPLIT_HERO' ||
                          siteConfig.layoutMode === 'BENTO_COLLAGE' ||
                          siteConfig.layoutMode === 'CENTERED_LUXURY';
                        const isTwoCol =
                          (siteConfig.layoutMode === 'SPLIT_HERO' ||
                            siteConfig.layoutMode === 'BENTO_COLLAGE') &&
                          viewport !== 'mobile';
                        const isCentered =
                          hc.align === 'CENTER' ||
                          siteConfig.layoutMode === 'CENTERED_LUXURY';
                        const previewFrameRadius =
                          hc.frameStyle === 'ARCH'
                            ? '90px 90px 6px 6px'
                            : hc.frameStyle === 'RECTANGLE'
                              ? '2px'
                              : previewRadiusPx;
                        const scrimOp = (hc.scrimOpacity ?? 58) / 100;

                        const renderPrevEl = (elId: string, type: string) => {
                          const pickEl = (ev: ReactMouseEvent) => {
                            ev.stopPropagation();
                            setStudioTab('sections');
                            setSelectedSectionId(sec.id);
                            setSelectedHeroElId(elId);
                          };
                          if (type === 'STATUS_PILL') {
                            return (
                              <span
                                key={elId}
                                onClick={pickEl}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold tracking-[0.08em] uppercase border"
                                style={{
                                  borderColor: isLightHero ? themeTokens.line : 'rgba(255,255,255,.3)',
                                  background: isLightHero ? themeTokens.white : 'rgba(255,255,255,.12)',
                                }}
                              >
                                <span className="w-1.5 h-1.5 rounded-full bg-ok" />
                                {hc.statusPillText.trim() ||
                                  siteConfig.heroEyebrow.trim() ||
                                  'Featured Kitchen · Live tables'}
                              </span>
                            );
                          }
                          if (type === 'HEADLINE') {
                            return (
                              <div
                                key={elId}
                                onClick={pickEl}
                                className="leading-tight font-semibold"
                                style={{
                                  fontFamily: previewHeadingCss,
                                  fontSize: viewport === 'mobile' ? 22 : 28,
                                }}
                              >
                                {previewHeroTitle}
                              </div>
                            );
                          }
                          if (type === 'SUBTITLE') {
                            return (
                              <p
                                key={elId}
                                onClick={pickEl}
                                className="text-[12px] opacity-85 max-w-[44ch]"
                                style={{ color: isLightHero ? themeTokens.stone : '#D9D3C8' }}
                              >
                                {previewHeroSub}
                              </p>
                            );
                          }
                          if (type === 'SEARCH_BAR') {
                            return (
                              <div
                                key={elId}
                                onClick={pickEl}
                                className="w-full max-w-[340px] p-1 flex items-center justify-between gap-2 border bg-white text-stone text-[11px]"
                                style={{
                                  borderColor: themeTokens.line,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                <span className="px-2 truncate">{hc.searchPlaceholder}</span>
                                <span
                                  className="px-2.5 py-1 text-[10.5px] font-semibold text-white shrink-0"
                                  style={{
                                    background: themeTokens.crimson,
                                    borderRadius: previewBtnRadiusPx,
                                  }}
                                >
                                  Search Menu
                                </span>
                              </div>
                            );
                          }
                          if (type === 'CTAS') {
                            return (
                              <div key={elId} onClick={pickEl} className="flex flex-wrap gap-2">
                                <span
                                  className="studio-btn px-3.5 py-1.5 text-[11.5px] font-semibold"
                                  style={{
                                    background:
                                      siteConfig.buttonStyle === 'OUTLINE'
                                        ? 'transparent'
                                        : themeTokens.crimson,
                                    color:
                                      siteConfig.buttonStyle === 'OUTLINE'
                                        ? themeTokens.crimson
                                        : '#fff',
                                    border: `1.5px solid ${themeTokens.crimson}`,
                                    borderRadius: previewBtnRadiusPx,
                                  }}
                                >
                                  {previewPrimaryCta}
                                </span>
                                <span
                                  className="studio-btn px-3.5 py-1.5 text-[11.5px] font-semibold border"
                                  style={{
                                    borderColor: isLightHero ? themeTokens.ink : '#fff',
                                    borderRadius: previewBtnRadiusPx,
                                  }}
                                >
                                  {previewSecondaryCta}
                                </span>
                              </div>
                            );
                          }
                          if (type === 'QUICK_CHIPS') {
                            const chips =
                              hc.quickChips.length > 0
                                ? hc.quickChips
                                : [{ label: 'Starters', href: '/menu' }, { label: 'Specials', href: '/menu' }, { label: 'Deals', href: '/menu' }];
                            return (
                              <div key={elId} onClick={pickEl} className="flex flex-wrap gap-1.5">
                                {chips.slice(0, 4).map((c, i) => (
                                  <span
                                    key={i}
                                    className="px-2 py-0.5 rounded-full border text-[10.5px] font-semibold"
                                    style={{
                                      borderColor: isLightHero ? themeTokens.line : 'rgba(255,255,255,.35)',
                                      background: isLightHero ? themeTokens.white : 'rgba(255,255,255,.12)',
                                    }}
                                  >
                                    {c.label}
                                  </span>
                                ))}
                              </div>
                            );
                          }
                          if (type === 'TRUST_BADGES') {
                            const badges =
                              hc.trustBadges.length > 0
                                ? hc.trustBadges
                                : [{ label: '50+ fresh dishes', sublabel: '' }, { label: 'Tables free tonight', sublabel: '' }];
                            return (
                              <div key={elId} onClick={pickEl} className="flex flex-wrap gap-3 text-[11px] opacity-85">
                                {badges.map((b, i) => (
                                  <span key={i}>
                                    <b>{b.label}</b> {b.sublabel}
                                  </span>
                                ))}
                              </div>
                            );
                          }
                          if (type === 'PROMO_RIBBON' && (hc.promoRibbonText.trim() || hc.promoRibbonCode.trim())) {
                            return (
                              <div
                                key={elId}
                                onClick={pickEl}
                                className="px-2.5 py-1 border border-dashed text-[11px] inline-flex items-center gap-2"
                                style={{
                                  borderColor: themeTokens.crimson,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                <span>{hc.promoRibbonText || 'Online Offer'}</span>
                                {hc.promoRibbonCode && (
                                  <b className="px-1.5 py-0.5 bg-crimson text-white text-[10px] rounded-[2px]">
                                    {hc.promoRibbonCode}
                                  </b>
                                )}
                              </div>
                            );
                          }
                          return null;
                        };

                        return (
                          <div
                            className="p-6 border-b relative overflow-hidden"
                            style={{
                              borderColor: themeTokens.line,
                              background: isLightHero ? themeTokens.canvas : themeTokens.ink,
                              color: isLightHero ? themeTokens.ink : '#fff',
                            }}
                          >
                            {!isLightHero && hc.videoUrl && (
                              <video
                                src={hc.videoUrl}
                                muted
                                loop
                                autoPlay
                                playsInline
                                className="absolute inset-0 w-full h-full object-cover"
                              />
                            )}
                            {!isLightHero && !hc.videoUrl && (hc.gallerySlides[0]?.imageUrl || siteConfig.heroImageUrl) && (
                              <img
                                src={hc.gallerySlides[0]?.imageUrl || siteConfig.heroImageUrl!}
                                alt={previewHeroTitle}
                                className="absolute inset-0 w-full h-full object-cover"
                              />
                            )}
                            {!isLightHero && (
                              <div
                                className="absolute inset-0"
                                style={{ background: `rgba(16,15,14,${scrimOp.toFixed(2)})` }}
                              />
                            )}

                            <div
                              className={`relative z-10 grid gap-4 items-center ${
                                isTwoCol ? 'grid-cols-2' : 'grid-cols-1'
                              }`}
                            >
                              <div
                                className={`flex flex-col gap-2.5 ${
                                  isCentered ? 'items-center text-center' : 'items-start text-left'
                                }`}
                                style={{
                                  order: isTwoCol && hc.imageSide === 'LEFT' ? 2 : 0,
                                }}
                              >
                                {heroEls.map((el) =>
                                  el.visible ? renderPrevEl(el.id, el.type) : null,
                                )}
                              </div>

                              {(siteConfig.layoutMode === 'SPLIT_HERO' ||
                                siteConfig.layoutMode === 'BENTO_COLLAGE' ||
                                siteConfig.layoutMode === 'CENTERED_LUXURY') && (
                                <div className="relative">
                                  {siteConfig.layoutMode === 'BENTO_COLLAGE' ? (
                                    <div className="grid grid-cols-[1.2fr_1fr] grid-rows-2 gap-1.5 h-[155px]">
                                      <div
                                        className="row-span-2 overflow-hidden border"
                                        style={{
                                          borderColor: themeTokens.line,
                                          background: themeTokens.linen,
                                          borderRadius: previewFrameRadius,
                                        }}
                                      >
                                        {hc.videoUrl ? (
                                          <video
                                            src={hc.videoUrl}
                                            muted
                                            loop
                                            autoPlay
                                            playsInline
                                            className="w-full h-full object-cover"
                                          />
                                        ) : siteConfig.heroImageUrl ? (
                                          <img
                                            src={siteConfig.heroImageUrl}
                                            alt={previewHeroTitle}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : null}
                                      </div>
                                      {[1, 2].map((sIdx) => {
                                        const subImg = hc.gallerySlides[sIdx]?.imageUrl;
                                        return (
                                          <div
                                            key={sIdx}
                                            className="overflow-hidden border"
                                            style={{
                                              borderColor: themeTokens.line,
                                              background: themeTokens.linen,
                                              borderRadius: previewRadiusPx,
                                            }}
                                          >
                                            {subImg && (
                                              <img
                                                src={subImg}
                                                alt="Bento collage"
                                                className="w-full h-full object-cover"
                                              />
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div
                                      className="h-[150px] border overflow-hidden flex items-center justify-center"
                                      style={{
                                        borderColor: themeTokens.line,
                                        background: themeTokens.linen,
                                        borderRadius: previewFrameRadius,
                                      }}
                                    >
                                      {hc.videoUrl ? (
                                        <video
                                          src={hc.videoUrl}
                                          muted
                                          loop
                                          autoPlay
                                          playsInline
                                          className="w-full h-full object-cover"
                                        />
                                      ) : siteConfig.heroImageUrl ? (
                                        <img
                                          src={siteConfig.heroImageUrl}
                                          alt={previewHeroTitle}
                                          className="w-full h-full object-cover"
                                        />
                                      ) : (
                                        <span
                                          className="text-[11px] font-medium"
                                          style={{ color: themeTokens.stone }}
                                        >
                                          Hero photo / video
                                        </span>
                                      )}
                                    </div>
                                  )}

                                  {heroEls.some((e) => e.type === 'SPOTLIGHT_CARD' && e.visible) &&
                                    (hc.spotlight.title.trim() || hc.spotlight.enabled) && (
                                      <div
                                        className="mt-2 p-2 border bg-white text-ink text-[11px] flex items-center justify-between gap-2"
                                        style={{
                                          borderColor: themeTokens.line,
                                          borderRadius: previewRadiusPx,
                                        }}
                                      >
                                        <div>
                                          <b className="text-crimson uppercase text-[9.5px] block">
                                            {hc.spotlight.badge}
                                          </b>
                                          <b>{hc.spotlight.title || 'Featured Dish'}</b>
                                        </div>
                                        {hc.spotlight.priceLabel && <b>{hc.spotlight.priceLabel}</b>}
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })()}

                      {sec.type === 'HIGHLIGHTS' && (
                        <div
                          className="grid border-b"
                          style={{
                            gridTemplateColumns:
                              viewport === 'mobile'
                                ? '1fr'
                                : `repeat(${Math.max(1, siteConfig.highlights.length || 3)}, 1fr)`,
                            borderColor: themeTokens.line,
                            background: themeTokens.white,
                          }}
                        >
                          {(siteConfig.highlights.length > 0
                            ? siteConfig.highlights
                            : [
                                { eyebrow: '01', title: 'Wok Fired', subtitle: 'Cooked fresh to order' },
                                { eyebrow: '02', title: 'Handcrafted', subtitle: 'House sauces & dim sum' },
                                { eyebrow: '03', title: 'Evening Service', subtitle: 'Dine-in & takeaway' },
                              ]
                          ).map((h, i) => (
                            <div
                              key={i}
                              className="p-4 border-r last:border-r-0"
                              style={{ borderColor: themeTokens.line }}
                            >
                              <div
                                className="text-[10.5px] font-semibold"
                                style={{ color: themeTokens.crimson }}
                              >
                                {h.eyebrow || `0${i + 1}`}
                              </div>
                              <div
                                className="text-[15px] font-semibold mt-0.5"
                                style={{ fontFamily: previewHeadingCss }}
                              >
                                {h.title}
                              </div>
                              <div className="text-[11.5px]" style={{ color: themeTokens.stone }}>
                                {h.subtitle}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {sec.type === 'MARQUEE' && (
                        <div
                          className="px-4 py-2.5 text-white text-[11px] font-semibold tracking-[0.08em] uppercase overflow-hidden whitespace-nowrap"
                          style={{ background: themeTokens.crimson }}
                        >
                          {(marqueeText.split(/\r?\n|,/).filter(Boolean).length > 0
                            ? marqueeText.split(/\r?\n|,/).filter(Boolean)
                            : ['Chef Specials', 'Fresh Ingredients', 'Order Online']
                          ).join('  ·  ')}
                        </div>
                      )}

                      {sec.type === 'SPECIALS' && (
                        <div
                          className="p-5 border-b"
                          style={{ borderColor: themeTokens.line, background: themeTokens.canvas }}
                        >
                          <div className="flex items-baseline justify-between gap-2 mb-3">
                            <div>
                              <div
                                className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                                style={{ color: themeTokens.crimson }}
                              >
                                {sec.eyebrow.trim() || "Chef's Picks"}
                              </div>
                              <div
                                className="text-[18px] font-semibold"
                                style={{ fontFamily: previewHeadingCss }}
                              >
                                {sec.title.trim() || 'Specials from the kitchen'}
                              </div>
                            </div>
                            <span className="text-[11.5px] underline">View menu →</span>
                          </div>
                          <div
                            className={`grid gap-2.5 ${
                              viewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-3'
                            }`}
                          >
                            {['Signature Dish 1', 'Signature Dish 2', 'Signature Dish 3'].map(
                              (d) => (
                                <div
                                  key={d}
                                  className="p-3 border"
                                  style={{
                                    background: themeTokens.white,
                                    borderColor: themeTokens.line,
                                    borderRadius: previewRadiusPx,
                                  }}
                                >
                                  <div
                                    className="h-14 mb-2"
                                    style={{
                                      background: themeTokens.linen,
                                      borderRadius: previewRadiusPx,
                                    }}
                                  />
                                  <div className="text-[12.5px] font-semibold">{d}</div>
                                  <div
                                    className="text-[12px] font-semibold"
                                    style={{ color: themeTokens.crimson }}
                                  >
                                    £9.99
                                  </div>
                                </div>
                              ),
                            )}
                          </div>
                        </div>
                      )}

                      {sec.type === 'OFFERS' && (
                        <div
                          className="p-5 border-b"
                          style={{ borderColor: themeTokens.line, background: themeTokens.linen }}
                        >
                          <div
                            className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                            style={{ color: themeTokens.crimson }}
                          >
                            {sec.eyebrow.trim() || 'Promotions'}
                          </div>
                          <div
                            className="text-[18px] font-semibold"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Offers & Events'}
                          </div>
                        </div>
                      )}

                      {sec.type === 'STORY' && (
                        <div
                          className="p-5 border-b"
                          style={{ borderColor: themeTokens.line, background: themeTokens.canvas }}
                        >
                          <div
                            className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                            style={{ color: themeTokens.crimson }}
                          >
                            {siteConfig.storyEyebrow.trim() || 'Our story'}
                          </div>
                          <div
                            className="text-[18px] font-semibold mt-0.5"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {siteConfig.storyTitle.trim() || `Inside ${settings.name}`}
                          </div>
                          <p
                            className="text-[12px] mt-1 line-clamp-2"
                            style={{ color: themeTokens.stone }}
                          >
                            {storyText.trim() || 'Crafted fresh daily by our kitchen team.'}
                          </p>
                        </div>
                      )}

                      {sec.type === 'BOOKING_CALLOUT' && (
                        <div
                          className="p-5 flex items-center justify-between gap-3 text-white"
                          style={{ background: themeTokens.ink }}
                        >
                          <div>
                            <div
                              className="text-[18px] font-semibold"
                              style={{ fontFamily: previewHeadingCss }}
                            >
                              {sec.title.trim() || 'Reserve your table'}
                            </div>
                            <div className="text-[11.5px] opacity-80">
                              {sec.subtitle.trim() || 'Live floor plan & instant confirmation'}
                            </div>
                          </div>
                          <span
                            className="px-3 py-1.5 text-[11.5px] font-semibold border border-white shrink-0"
                            style={{ borderRadius: previewBtnRadiusPx }}
                          >
                            {previewSecondaryCta}
                          </span>
                        </div>
                      )}

                      {sec.type === 'RICH_SPLIT' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className={`grid gap-4 items-center ${
                              viewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'
                            }`}
                          >
                            <div
                              style={{
                                order:
                                  sec.imagePosition === 'LEFT' && viewport !== 'mobile' ? 1 : 0,
                              }}
                            >
                              {sec.eyebrow.trim() && (
                                <div
                                  className="text-[10px] font-bold uppercase tracking-[0.1em]"
                                  style={{ color: surf.dark ? '#F5E6CC' : themeTokens.crimson }}
                                >
                                  {sec.eyebrow}
                                </div>
                              )}
                              <div
                                className="text-[17px] font-semibold mt-0.5"
                                style={{ fontFamily: previewHeadingCss }}
                              >
                                {sec.title.trim() || 'Media & Text Split'}
                              </div>
                              {sec.subtitle.trim() && (
                                <p className="text-[11.5px] opacity-80 mt-1">{sec.subtitle}</p>
                              )}
                            </div>
                            <div
                              className="h-28 border overflow-hidden flex items-center justify-center"
                              style={{
                                borderColor: themeTokens.line,
                                background: themeTokens.linen,
                                borderRadius: previewRadiusPx,
                              }}
                            >
                              {sec.imageUrl ? (
                                <img
                                  src={sec.imageUrl}
                                  alt={sec.title || 'Split'}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[11px]" style={{ color: themeTokens.stone }}>
                                  Split Photo
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )}

                      {sec.type === 'IMAGE_BANNER' && (
                        <div
                          className="p-6 relative overflow-hidden text-white border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: themeTokens.ink,
                            textAlign: sec.align === 'CENTER' ? 'center' : 'left',
                          }}
                        >
                          {sec.imageUrl && (
                            <img
                              src={sec.imageUrl}
                              alt={sec.title || 'Banner'}
                              className="absolute inset-0 w-full h-full object-cover opacity-45"
                            />
                          )}
                          <div className="relative z-10">
                            <div
                              className="text-[18px] font-semibold"
                              style={{ fontFamily: previewHeadingCss }}
                            >
                              {sec.title.trim() || 'Full-Width Photo Banner'}
                            </div>
                            {sec.subtitle.trim() && (
                              <p className="text-[11.5px] opacity-85 mt-1">{sec.subtitle}</p>
                            )}
                          </div>
                        </div>
                      )}

                      {sec.type === 'FEATURE_GRID' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2.5"
                            style={{
                              fontFamily: previewHeadingCss,
                              textAlign: sec.align === 'CENTER' ? 'center' : 'left',
                            }}
                          >
                            {sec.title.trim() || 'Feature Cards Grid'}
                          </div>
                          <div
                            className="grid gap-2"
                            style={{
                              gridTemplateColumns:
                                viewport === 'mobile'
                                  ? '1fr'
                                  : `repeat(${Math.min(4, sec.columns || 3)}, minmax(0, 1fr))`,
                            }}
                          >
                            {sec.cards.slice(0, 4).map((c, i) => (
                              <div
                                key={i}
                                className="p-2.5 border"
                                style={{
                                  borderColor: themeTokens.line,
                                  background: surf.dark ? 'rgba(255,255,255,.06)' : themeTokens.white,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                {c.imageUrl && (
                                  <img
                                    src={c.imageUrl}
                                    alt={c.title}
                                    className="w-full h-14 object-cover mb-1.5"
                                    style={{ borderRadius: previewRadiusPx }}
                                  />
                                )}
                                <div className="text-[12px] font-semibold">{c.title}</div>
                                <div className="text-[10.5px] opacity-75 line-clamp-2">{c.body}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {sec.type === 'RICH_TEXT' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg,
                            color: surf.fg,
                            textAlign: sec.align === 'CENTER' ? 'center' : 'left',
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Editorial Text Block'}
                          </div>
                          <p className="text-[11.5px] opacity-80 mt-1 line-clamp-2">
                            {sec.body.trim() || 'Long-form paragraphs and information.'}
                          </p>
                        </div>
                      )}

                      {sec.type === 'GALLERY' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg === themeTokens.canvas ? themeTokens.linen : surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2.5"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Photo Gallery'}
                          </div>
                          <div
                            className="grid gap-2"
                            style={{
                              gridTemplateColumns:
                                viewport === 'mobile'
                                  ? '1fr 1fr'
                                  : `repeat(${sec.columns || 3}, minmax(0, 1fr))`,
                            }}
                          >
                            {(sec.photos.length > 0
                              ? sec.photos.slice(0, 8)
                              : [{ imageUrl: '', caption: 'Add photos' }]
                            ).map((p, i) => (
                              <div
                                key={i}
                                className="h-20 border overflow-hidden flex items-center justify-center"
                                style={{
                                  background: themeTokens.white,
                                  borderColor: themeTokens.line,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                {p.imageUrl ? (
                                  <img
                                    src={p.imageUrl}
                                    alt={p.caption || 'Gallery'}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span
                                    className="text-[11px]"
                                    style={{ color: themeTokens.stone }}
                                  >
                                    Photo #{i + 1}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {sec.type === 'TESTIMONIALS' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2.5"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Guest Reviews'}
                          </div>
                          <div
                            className={`grid gap-2 ${
                              viewport === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'
                            }`}
                          >
                            {sec.testimonials.slice(0, 2).map((rev, i) => (
                              <div
                                key={i}
                                className="p-3 border text-[12px]"
                                style={{
                                  background: surf.dark ? 'rgba(255,255,255,.06)' : themeTokens.white,
                                  borderColor: themeTokens.line,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                <div style={{ color: surf.dark ? '#F5E6CC' : themeTokens.crimson }}>
                                  {'★'.repeat(rev.rating)}
                                </div>
                                <p className="mt-1">“{rev.quote || 'Great food'}”</p>
                                <div className="mt-1.5 text-[11px] font-semibold opacity-75">
                                  — {rev.author}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {sec.type === 'FAQ' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg === themeTokens.canvas ? themeTokens.linen : surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Frequently Asked Questions'}
                          </div>
                          <div className="grid gap-1.5">
                            {sec.faqs.slice(0, 3).map((faq, i) => (
                              <div
                                key={i}
                                className="p-2.5 border text-[12px] font-semibold"
                                style={{
                                  background: surf.dark ? 'rgba(255,255,255,.06)' : themeTokens.white,
                                  borderColor: themeTokens.line,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                + {faq.question || `Question ${i + 1}`}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {sec.type === 'CTA_BANNER' && (
                        <div className="p-5">
                          <div
                            className="p-5 flex flex-wrap items-center justify-between gap-3 border"
                            style={{
                              background:
                                sec.tone === 'LIGHT'
                                  ? themeTokens.linen
                                  : sec.tone === 'ACCENT'
                                    ? themeTokens.crimson
                                    : themeTokens.ink,
                              color: sec.tone === 'LIGHT' ? themeTokens.ink : '#fff',
                              borderColor: themeTokens.line,
                              borderRadius: previewRadiusPx,
                            }}
                          >
                            <div>
                              <div
                                className="text-[17px] font-semibold"
                                style={{ fontFamily: previewHeadingCss }}
                              >
                                {sec.title.trim() || 'Special Promotion'}
                              </div>
                              {sec.subtitle.trim() && (
                                <p className="text-[12px] opacity-85 mt-0.5">{sec.subtitle}</p>
                              )}
                            </div>
                            <span
                              className="px-3 py-1.5 text-[11.5px] font-semibold border"
                              style={{
                                borderColor: sec.tone === 'LIGHT' ? themeTokens.ink : '#fff',
                                borderRadius: previewBtnRadiusPx,
                              }}
                            >
                              {sec.ctaLabel.trim() || 'Learn more'}
                            </span>
                          </div>
                        </div>
                      )}

                      {sec.type === 'LOCATION_HOURS' && (
                        <div
                          className="p-5 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background: surf.bg === themeTokens.canvas ? themeTokens.linen : surf.bg,
                            color: surf.fg,
                          }}
                        >
                          <div
                            className="text-[17px] font-semibold"
                            style={{ fontFamily: previewHeadingCss }}
                          >
                            {sec.title.trim() || 'Location & Opening Hours'}
                          </div>
                          <div className="text-[12px] mt-1 opacity-75">
                            {settings.addressLine1} · {settings.phone}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Footer Preview */}
              <div
                className="p-4 text-[11.5px] flex flex-wrap items-center justify-between gap-2"
                style={{ background: themeTokens.ink, color: '#D9D3C8' }}
              >
                <span>
                  <b className="text-white">{settings.name}</b> ·{' '}
                  {siteConfig.footerBlurb.trim() || settings.tagline}
                </span>
                <span>{settings.cityPostcode}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
