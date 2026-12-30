'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import {
  AdminSettingsResponseSchema,
  getDefaultHomeSections,
  THEME_PRESETS,
  type AdminSettingsResponse,
  type HomeLayoutMode,
  type HomeSectionBlock,
  type HomeSectionType,
  type SiteConfig,
  type SiteCornerRadius,
  type SiteFontPairing,
  type SiteHeaderStyle,
  type SiteHighlightCard,
  type SitePrinciple,
  type SiteSurfaceTone,
  type SocialLinks,
  type ThemeTokens,
} from '@shabankyo/shared';
import { BrandLogo } from '@/components/BrandLogo';
import { apiFetch } from '@/lib/api-client';
import { uploadAdminMedia } from '@/lib/media-upload';

interface AdminWebsiteCustomizerProps {
  settings: AdminSettingsResponse;
  mediaConfigured: boolean;
  onSaved: (updated: AdminSettingsResponse) => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

type StudioTab = 'sections' | 'header' | 'design' | 'story';
type PreviewViewport = 'desktop' | 'tablet' | 'mobile';

const SECTION_LABELS: Record<HomeSectionType, { title: string; subtitle: string; custom?: boolean }> = {
  HERO: { title: 'Hero Banner', subtitle: 'Headline, CTAs & layout mode' },
  HIGHLIGHTS: { title: 'Highlights Bar', subtitle: 'Up to 4 regional or kitchen cards' },
  MARQUEE: { title: 'Scrolling Ticker', subtitle: 'Signature dish strip' },
  SPECIALS: { title: 'Specials & Categories', subtitle: 'Top dishes & deals link' },
  OFFERS: { title: 'Offers & Events', subtitle: 'Promotions from Offers tab' },
  STORY: { title: 'Brand Story & Stats', subtitle: 'Photos, story accordion & stats' },
  BOOKING_CALLOUT: { title: 'Table Booking Callout', subtitle: 'Live tonight availability' },
  GALLERY: { title: 'Photo Gallery', subtitle: '2–4 column interior & dish grid', custom: true },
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
  { type: 'GALLERY', label: '+ Photo Gallery', desc: 'Up to 6 photos in 2–4 columns' },
  { type: 'TESTIMONIALS', label: '+ Testimonials', desc: 'Guest quotes & 5-star ratings' },
  { type: 'FAQ', label: '+ FAQ Accordion', desc: 'Expandable common questions' },
  { type: 'CTA_BANNER', label: '+ Promo CTA Banner', desc: 'Announcement with custom button' },
  { type: 'LOCATION_HOURS', label: '+ Location & Hours', desc: 'Live address & opening schedule' },
];

const LAYOUT_OPTIONS: Array<{
  mode: HomeLayoutMode;
  title: string;
  description: string;
}> = [
  {
    mode: 'EDITORIAL',
    title: 'Editorial Full-Bleed',
    description: 'Full-width banner with headline overlay',
  },
  {
    mode: 'SPLIT_HERO',
    title: 'Split Showcase',
    description: '2-column canvas with framed hero photography',
  },
  {
    mode: 'EXPRESS_MENU',
    title: 'Express Order-First',
    description: 'Compact top strip putting food ordering first',
  },
];

const FONT_OPTIONS: Array<{
  id: SiteFontPairing;
  name: string;
  desc: string;
}> = [
  { id: 'EDITORIAL_SERIF', name: 'Editorial Serif', desc: 'Fraunces display + Plus Jakarta Sans' },
  { id: 'MODERN_SANS', name: 'Modern Sans', desc: 'Crisp geometric sans-serif throughout' },
  { id: 'WARM_BISTRO', name: 'Warm Bistro', desc: 'Classic book-serif headings + clean body' },
  { id: 'BOLD_STREET', name: 'Bold Street', desc: 'Tight-tracked contemporary headline face' },
];

const RADIUS_OPTIONS: Array<{ id: SiteCornerRadius; label: string; px: string }> = [
  { id: 'SHARP', label: 'Sharp', px: '2px' },
  { id: 'SOFT', label: 'Soft', px: '6px' },
  { id: 'ROUNDED', label: 'Rounded', px: '12px' },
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

async function compressBrandImageFile(file: File, maxDim = 1400): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a PNG, JPG, or WebP image file.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file'));
    el.src = dataUrl;
  });

  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(img, 0, 0, w, h);

  const webp = canvas.toDataURL('image/webp', 0.84);
  if (webp.startsWith('data:image/webp') && webp.length < 340_000) return webp;
  const jpeg = canvas.toDataURL('image/jpeg', 0.84);
  if (jpeg.length < 340_000) return jpeg;
  return canvas.toDataURL('image/jpeg', 0.65);
}

function ImageUploadField({
  label,
  hint,
  value,
  uploading,
  mediaConfigured,
  maxDim,
  onChange,
  onUploadStart,
  onUploadEnd,
  onFlash,
  onError,
}: {
  label: string;
  hint?: string;
  value: string | null;
  uploading: boolean;
  mediaConfigured: boolean;
  maxDim?: number;
  onChange: (next: string | null) => void;
  onUploadStart: () => void;
  onUploadEnd: () => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}) {
  return (
    <div className="field">
      <div className="flex items-center justify-between gap-2">
        <span>{label}</span>
        <span className="text-[10.5px] font-bold text-stone">
          {mediaConfigured ? 'Cloud S3 CDN' : 'Local inline'}
        </span>
      </div>
      <div className="flex gap-2 items-center">
        <input
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value.trim() ? e.target.value : null)}
          placeholder="https://… or upload image"
        />
        <label className="btn ghost sm shrink-0 cursor-pointer">
          {uploading ? 'Uploading…' : 'Upload'}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={uploading}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              onUploadStart();
              try {
                const uploaded = await uploadAdminMedia(file, 'brand');
                const url = uploaded
                  ? uploaded.url
                  : await compressBrandImageFile(file, maxDim ?? 1400);
                onChange(url);
                onFlash(`Loaded ${label} (click Save & Publish to go live)`);
              } catch (err) {
                onError(err);
              } finally {
                onUploadEnd();
              }
            }}
          />
        </label>
        {value && (
          <button type="button" className="mini shrink-0" onClick={() => onChange(null)}>
            Clear
          </button>
        )}
      </div>
      {hint && <small className="text-[11.5px] text-stone font-normal">{hint}</small>}
    </div>
  );
}

function resolveSectionsFromConfig(cfg: SiteConfig): HomeSectionBlock[] {
  return cfg.homeSections && cfg.homeSections.length > 0
    ? cfg.homeSections
    : getDefaultHomeSections(cfg);
}

function buildSectionSeed(type: HomeSectionType): HomeSectionBlock {
  const uid = `blk-${type.toLowerCase()}-${Date.now().toString(36)}`;
  if (type === 'GALLERY') {
    return {
      id: uid,
      type,
      visible: true,
      eyebrow: 'Atmosphere',
      title: 'Inside our kitchen & dining room',
      subtitle: 'Freshly plated dishes and warm evening service.',
      ctaLabel: '',
      ctaHref: '',
      tone: 'LIGHT',
      columns: 3,
      photos: [],
      testimonials: [],
      faqs: [],
    };
  }
  if (type === 'TESTIMONIALS') {
    return {
      id: uid,
      type,
      visible: true,
      eyebrow: 'Guest reviews',
      title: 'Loved by locals & regulars',
      subtitle: '',
      ctaLabel: '',
      ctaHref: '',
      tone: 'LIGHT',
      columns: 3,
      photos: [],
      testimonials: [
        {
          author: 'Maya S.',
          quote: 'Fresh flavours, quick table service, and the momos are unbeatable.',
          rating: 5,
          source: 'Google',
        },
        {
          author: 'Daniel K.',
          quote: 'Booked online in seconds and food arrived piping hot.',
          rating: 5,
          source: 'Local Guide',
        },
      ],
      faqs: [],
    };
  }
  if (type === 'FAQ') {
    return {
      id: uid,
      type,
      visible: true,
      eyebrow: 'Good to know',
      title: 'Frequently asked questions',
      subtitle: '',
      ctaLabel: '',
      ctaHref: '',
      tone: 'LIGHT',
      columns: 3,
      photos: [],
      testimonials: [],
      faqs: [
        {
          question: 'Do you cater for allergies and dietary needs?',
          answer: 'Yes — every dish lists the 14 UK allergens and can be adjusted by our kitchen.',
        },
        {
          question: 'Can we book for larger groups or celebrations?',
          answer: 'Groups of 6+ can reserve tables together online or message us for set menus.',
        },
      ],
    };
  }
  if (type === 'CTA_BANNER') {
    return {
      id: uid,
      type,
      visible: true,
      eyebrow: 'Limited offer',
      title: 'Private dining & catering for your next event',
      subtitle: 'Custom party platters and dedicated hospitality for 15–80 guests.',
      ctaLabel: 'Enquire now',
      ctaHref: '/contact',
      tone: 'ACCENT',
      columns: 3,
      photos: [],
      testimonials: [],
      faqs: [],
    };
  }
  return {
    id: uid,
    type,
    visible: true,
    eyebrow: 'Visit us',
    title: 'Location & Opening Hours',
    subtitle: 'Walk-ins welcome daily alongside online reservations.',
    ctaLabel: '',
    ctaHref: '',
    tone: 'LIGHT',
    columns: 3,
    photos: [],
    testimonials: [],
    faqs: [],
  };
}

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
  }, [settings]);

  const activePresetId =
    THEME_PRESETS.find(
      (p) =>
        p.tokens.canvas.toLowerCase() === themeTokens.canvas.toLowerCase() &&
        p.tokens.crimson.toLowerCase() === themeTokens.crimson.toLowerCase() &&
        p.tokens.ink.toLowerCase() === themeTokens.ink.toLowerCase(),
    )?.id ?? null;

  const selectedSection =
    sections.find((s) => s.id === selectedSectionId) ?? sections[0] ?? null;

  const updateSection = (id: string, patch: Partial<HomeSectionBlock>) => {
    setSections((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    setSections((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      if (!item) return prev;
      next.splice(target, 0, item);
      return next;
    });
  };

  const addCustomSection = (type: HomeSectionType) => {
    if (sections.length >= 20) return;
    const created = buildSectionSeed(type);
    setSections((prev) => [...prev, created]);
    setSelectedSectionId(created.id);
    setAddBlockOpen(false);
    setStudioTab('sections');
  };

  const removeCustomSection = (id: string) => {
    setSections((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (selectedSectionId === id) {
        setSelectedSectionId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const updateHighlight = (index: number, patch: Partial<SiteHighlightCard>) => {
    setSiteConfig((prev) => ({
      ...prev,
      highlights: prev.highlights.map((h, i) => (i === index ? { ...h, ...patch } : h)),
    }));
  };

  const addHighlight = () => {
    setSiteConfig((prev) => {
      if (prev.highlights.length >= 4) return prev;
      const nextNum = String(prev.highlights.length + 1).padStart(2, '0');
      return {
        ...prev,
        highlights: [
          ...prev.highlights,
          {
            eyebrow: nextNum,
            title: 'House Special',
            subtitle: 'Cooked fresh to order',
            description: '',
            imageUrl: null,
          },
        ],
      };
    });
  };

  const moveHighlight = (index: number, delta: -1 | 1) => {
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
    setSiteConfig((prev) => {
      if (prev.principles.length >= 4) return prev;
      return {
        ...prev,
        principles: [
          ...prev.principles,
          {
            title: 'Freshly Prepared',
            body: 'Cooked in small batches using locally sourced ingredients.',
          },
        ],
      };
    });
  };

  const removePrinciple = (index: number) => {
    setSiteConfig((prev) => ({
      ...prev,
      principles: prev.principles.filter((_, i) => i !== index),
    }));
  };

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

      const cleanedSections = sections.map((sec) => ({
        ...sec,
        photos: (sec.photos ?? []).filter((p) => p.imageUrl.trim().length > 0),
        testimonials: (sec.testimonials ?? []).filter(
          (t) => t.author.trim().length > 0 && t.quote.trim().length > 0,
        ),
        faqs: (sec.faqs ?? []).filter(
          (f) => f.question.trim().length > 0 && f.answer.trim().length > 0,
        ),
      }));

      const highlightsSec = cleanedSections.find((s) => s.type === 'HIGHLIGHTS');
      const marqueeSec = cleanedSections.find((s) => s.type === 'MARQUEE');
      const specialsSec = cleanedSections.find((s) => s.type === 'SPECIALS');

      const nextSiteConfig: SiteConfig = {
        ...siteConfig,
        homeSections: cleanedSections,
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
      onFlash('Published website design, sections & theme');
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  };

  const previewRadiusPx =
    siteConfig.cornerRadius === 'SHARP'
      ? '2px'
      : siteConfig.cornerRadius === 'ROUNDED'
        ? '12px'
        : '6px';
  const previewHeadingFont =
    siteConfig.fontPairing === 'MODERN_SANS' || siteConfig.fontPairing === 'BOLD_STREET'
      ? 'var(--font-jakarta), system-ui, sans-serif'
      : siteConfig.fontPairing === 'WARM_BISTRO'
        ? 'Georgia, "Times New Roman", var(--font-fraunces), serif'
        : 'var(--serif)';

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
    '--serif': previewHeadingFont,
    backgroundColor: themeTokens.canvas,
    color: themeTokens.ink,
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

  return (
    <div className="grid gap-4">
      {/* Sticky Studio Top Bar */}
      <div className="studio-bar">
        <div>
          <h2 className="h3" style={{ marginBottom: 0 }}>
            Website Builder &amp; Theme Studio
          </h2>
          <p className="text-[12.5px] text-stone mt-0.5">
            Reorder sections, add custom blocks, pick fonts &amp; colours — click any block in
            the preview to edit it live.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <a href="/" target="_blank" rel="noreferrer" className="btn ghost sm" style={{ height: 34 }}>
            Open Live Site ↗
          </a>

          <button
            type="button"
            className="btn sm"
            style={{ height: 34 }}
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Publishing…' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {/* Main Split-Screen Studio */}
      <div className="studio-grid">
        {/* LEFT: Tabbed Editor Sidebar */}
        <div className="studio-sidebar">
          <div className="studio-tabs" role="tablist">
            {(
              [
                ['sections', 'Sections'],
                ['header', 'Header & Bar'],
                ['design', 'Design & Fonts'],
                ['story', 'Story Page'],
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

          {/* TAB 1: Sections & Block Inspector */}
          {studioTab === 'sections' && (
            <div className="studio-pane">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-stone">
                  Homepage sections ({sections.filter((s) => s.visible).length} visible)
                </span>
                <button
                  type="button"
                  className="btn dark sm"
                  style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                  disabled={sections.length >= 20}
                  onClick={() => setAddBlockOpen((v) => !v)}
                >
                  {addBlockOpen ? 'Close' : '+ Add Section'}
                </button>
              </div>

              {addBlockOpen && (
                <div className="p-2.5 rounded-[6px] border border-line bg-canvas grid gap-1.5">
                  <span className="text-[11px] font-semibold text-stone">
                    Insert a custom WordPress-style block
                  </span>
                  {CUSTOM_BLOCK_PALETTE.map((item) => (
                    <button
                      key={item.type}
                      type="button"
                      onClick={() => addCustomSection(item.type)}
                      className="p-2 rounded-[4px] border border-line bg-white hover:border-ink text-left flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[12.5px] text-ink">{item.label}</span>
                      <span className="text-[11px] text-stone">{item.desc}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Ordered Section List */}
              <div className="grid gap-1.5">
                {sections.map((sec, idx) => {
                  const meta = SECTION_LABELS[sec.type];
                  const isSelected = selectedSection?.id === sec.id;
                  return (
                    <div
                      key={sec.id}
                      className={`studio-sec-row${isSelected ? ' active' : ''}${
                        !sec.visible ? ' is-hidden' : ''
                      }`}
                    >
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
                          aria-label={`Move ${meta.title} up`}
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="mini"
                          style={{ height: 26, padding: '0 6px' }}
                          disabled={idx === sections.length - 1}
                          onClick={() => moveSection(idx, 1)}
                          aria-label={`Move ${meta.title} down`}
                          title="Move down"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          className="mini"
                          style={{
                            height: 26,
                            padding: '0 7px',
                            color: sec.visible ? 'var(--ok)' : 'var(--stone)',
                          }}
                          onClick={() => updateSection(sec.id, { visible: !sec.visible })}
                          title={sec.visible ? 'Hide section' : 'Show section'}
                        >
                          {sec.visible ? 'Shown' : 'Hidden'}
                        </button>
                        {meta.custom && (
                          <button
                            type="button"
                            className="mini text-crimson"
                            style={{ height: 26, padding: '0 6px' }}
                            onClick={() => removeCustomSection(sec.id)}
                            title="Delete section"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Section Inspector */}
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

                  {/* HERO INSPECTOR */}
                  {selectedSection.type === 'HERO' && (
                    <div className="grid gap-3">
                      <div>
                        <span className="tk-lbl">Hero layout style</span>
                        <div className="grid gap-1.5">
                          {LAYOUT_OPTIONS.map((opt) => (
                            <button
                              key={opt.mode}
                              type="button"
                              onClick={() =>
                                setSiteConfig((prev) => ({ ...prev, layoutMode: opt.mode }))
                              }
                              className={`p-2.5 rounded-[4px] border text-left transition-colors ${
                                siteConfig.layoutMode === opt.mode
                                  ? 'border-crimson bg-canvas'
                                  : 'border-line bg-white hover:border-ink'
                              }`}
                            >
                              <div className="text-[13px] font-semibold text-ink">{opt.title}</div>
                              <div className="text-[11.5px] text-stone">{opt.description}</div>
                            </button>
                          ))}
                        </div>
                      </div>

                      <ImageUploadField
                        label="Hero Banner Photo"
                        hint="Shown full-bleed in Editorial or framed in Split Showcase"
                        value={siteConfig.heroImageUrl}
                        uploading={uploadingKey === 'hero'}
                        mediaConfigured={mediaConfigured}
                        maxDim={1600}
                        onChange={(next) =>
                          setSiteConfig((prev) => ({ ...prev, heroImageUrl: next }))
                        }
                        onUploadStart={() => setUploadingKey('hero')}
                        onUploadEnd={() => setUploadingKey(null)}
                        onFlash={onFlash}
                        onError={onError}
                      />

                      <label className="field">
                        <span>Hero Eyebrow</span>
                        <input
                          maxLength={80}
                          value={siteConfig.heroEyebrow}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({ ...prev, heroEyebrow: e.target.value }))
                          }
                          placeholder="Default: East Asian Kitchen · Dine-in & Takeaway"
                        />
                      </label>

                      <label className="field">
                        <span>Main Hero Headline</span>
                        <input
                          maxLength={120}
                          value={siteConfig.heroTitle}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({ ...prev, heroTitle: e.target.value }))
                          }
                          placeholder={`Default: ${settings.name}`}
                        />
                      </label>

                      <label className="field">
                        <span>Hero Subtitle</span>
                        <textarea
                          rows={2}
                          maxLength={260}
                          value={siteConfig.heroSubtitle}
                          onChange={(e) =>
                            setSiteConfig((prev) => ({ ...prev, heroSubtitle: e.target.value }))
                          }
                          placeholder={settings.tagline}
                        />
                      </label>

                      <div className="grid2">
                        <label className="field">
                          <span>Primary Button</span>
                          <input
                            maxLength={40}
                            value={siteConfig.primaryCtaLabel}
                            onChange={(e) =>
                              setSiteConfig((prev) => ({
                                ...prev,
                                primaryCtaLabel: e.target.value,
                              }))
                            }
                            placeholder="Order Online"
                          />
                        </label>
                        <label className="field">
                          <span>Booking Button</span>
                          <input
                            maxLength={40}
                            value={siteConfig.secondaryCtaLabel}
                            onChange={(e) =>
                              setSiteConfig((prev) => ({
                                ...prev,
                                secondaryCtaLabel: e.target.value,
                              }))
                            }
                            placeholder="Book a Table"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* HIGHLIGHTS INSPECTOR */}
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
                                  placeholder="01"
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

                  {/* MARQUEE INSPECTOR */}
                  {selectedSection.type === 'MARQUEE' && (
                    <label className="field">
                      <span>Scrolling Marquee Items (one per line, max 8)</span>
                      <textarea
                        rows={4}
                        value={marqueeText}
                        onChange={(e) => setMarqueeText(e.target.value)}
                        placeholder={'Steamed Momos\nClaypot Noodles\nCharcoal Grill'}
                      />
                    </label>
                  )}

                  {/* SPECIALS INSPECTOR */}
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
                          placeholder="Default: Chef's Signature Picks"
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
                          placeholder="Default: Specials from the wok"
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

                  {/* OFFERS / BOOKING_CALLOUT / STORY INSPECTORS */}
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

                  {/* CUSTOM GALLERY INSPECTOR */}
                  {selectedSection.type === 'GALLERY' && (
                    <div className="grid gap-2.5">
                      <div className="grid2">
                        <label className="field">
                          <span>Eyebrow</span>
                          <input
                            maxLength={80}
                            value={selectedSection.eyebrow}
                            onChange={(e) =>
                              updateSection(selectedSection.id, { eyebrow: e.target.value })
                            }
                          />
                        </label>
                        <label className="field">
                          <span>Columns</span>
                          <select
                            value={selectedSection.columns}
                            onChange={(e) =>
                              updateSection(selectedSection.id, {
                                columns: Number(e.target.value),
                              })
                            }
                          >
                            <option value={2}>2 columns</option>
                            <option value={3}>3 columns</option>
                            <option value={4}>4 columns</option>
                          </select>
                        </label>
                      </div>
                      <label className="field">
                        <span>Gallery Title</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Subtitle (optional)</span>
                        <input
                          maxLength={320}
                          value={selectedSection.subtitle}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { subtitle: e.target.value })
                          }
                        />
                      </label>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[12px] font-semibold text-stone">
                          Photos ({selectedSection.photos.length}/6)
                        </span>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={selectedSection.photos.length >= 6}
                          onClick={() =>
                            updateSection(selectedSection.id, {
                              photos: [
                                ...selectedSection.photos,
                                { imageUrl: '', caption: '' },
                              ],
                            })
                          }
                        >
                          + Add Photo
                        </button>
                      </div>

                      {selectedSection.photos.map((photo, pIdx) => (
                        <div
                          key={pIdx}
                          className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11.5px] font-semibold text-ink">
                              Photo #{pIdx + 1}
                            </span>
                            <button
                              type="button"
                              className="mini text-crimson"
                              onClick={() =>
                                updateSection(selectedSection.id, {
                                  photos: selectedSection.photos.filter((_, i) => i !== pIdx),
                                })
                              }
                            >
                              Remove
                            </button>
                          </div>
                          <ImageUploadField
                            label="Image"
                            value={photo.imageUrl || null}
                            uploading={uploadingKey === `gal-${selectedSection.id}-${pIdx}`}
                            mediaConfigured={mediaConfigured}
                            maxDim={1200}
                            onChange={(next) =>
                              updateSection(selectedSection.id, {
                                photos: selectedSection.photos.map((x, i) =>
                                  i === pIdx ? { ...x, imageUrl: next ?? '' } : x,
                                ),
                              })
                            }
                            onUploadStart={() =>
                              setUploadingKey(`gal-${selectedSection.id}-${pIdx}`)
                            }
                            onUploadEnd={() => setUploadingKey(null)}
                            onFlash={onFlash}
                            onError={onError}
                          />
                          <label className="field">
                            <span>Caption (optional)</span>
                            <input
                              maxLength={120}
                              value={photo.caption}
                              onChange={(e) =>
                                updateSection(selectedSection.id, {
                                  photos: selectedSection.photos.map((x, i) =>
                                    i === pIdx ? { ...x, caption: e.target.value } : x,
                                  ),
                                })
                              }
                              placeholder="e.g. Dining room candlelit tables"
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* CUSTOM TESTIMONIALS INSPECTOR */}
                  {selectedSection.type === 'TESTIMONIALS' && (
                    <div className="grid gap-2.5">
                      <label className="field">
                        <span>Section Title</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-stone">
                          Reviews ({selectedSection.testimonials.length}/6)
                        </span>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={selectedSection.testimonials.length >= 6}
                          onClick={() =>
                            updateSection(selectedSection.id, {
                              testimonials: [
                                ...selectedSection.testimonials,
                                { author: 'Guest Name', quote: '', rating: 5, source: 'Google' },
                              ],
                            })
                          }
                        >
                          + Add Review
                        </button>
                      </div>
                      {selectedSection.testimonials.map((rev, rIdx) => (
                        <div
                          key={rIdx}
                          className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11.5px] font-semibold text-ink">
                              Review #{rIdx + 1}
                            </span>
                            <button
                              type="button"
                              className="mini text-crimson"
                              onClick={() =>
                                updateSection(selectedSection.id, {
                                  testimonials: selectedSection.testimonials.filter(
                                    (_, i) => i !== rIdx,
                                  ),
                                })
                              }
                            >
                              Remove
                            </button>
                          </div>
                          <div className="grid2">
                            <label className="field">
                              <span>Author</span>
                              <input
                                maxLength={60}
                                value={rev.author}
                                onChange={(e) =>
                                  updateSection(selectedSection.id, {
                                    testimonials: selectedSection.testimonials.map((x, i) =>
                                      i === rIdx ? { ...x, author: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                            </label>
                            <label className="field">
                              <span>Source</span>
                              <input
                                maxLength={40}
                                value={rev.source}
                                onChange={(e) =>
                                  updateSection(selectedSection.id, {
                                    testimonials: selectedSection.testimonials.map((x, i) =>
                                      i === rIdx ? { ...x, source: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                            </label>
                          </div>
                          <label className="field">
                            <span>Quote</span>
                            <textarea
                              rows={2}
                              maxLength={360}
                              value={rev.quote}
                              onChange={(e) =>
                                updateSection(selectedSection.id, {
                                  testimonials: selectedSection.testimonials.map((x, i) =>
                                    i === rIdx ? { ...x, quote: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* CUSTOM FAQ INSPECTOR */}
                  {selectedSection.type === 'FAQ' && (
                    <div className="grid gap-2.5">
                      <label className="field">
                        <span>Section Title</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] font-semibold text-stone">
                          Questions ({selectedSection.faqs.length}/8)
                        </span>
                        <button
                          type="button"
                          className="btn ghost sm"
                          disabled={selectedSection.faqs.length >= 8}
                          onClick={() =>
                            updateSection(selectedSection.id, {
                              faqs: [...selectedSection.faqs, { question: '', answer: '' }],
                            })
                          }
                        >
                          + Add Question
                        </button>
                      </div>
                      {selectedSection.faqs.map((faq, fIdx) => (
                        <div
                          key={fIdx}
                          className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[11.5px] font-semibold text-ink">
                              Q#{fIdx + 1}
                            </span>
                            <button
                              type="button"
                              className="mini text-crimson"
                              onClick={() =>
                                updateSection(selectedSection.id, {
                                  faqs: selectedSection.faqs.filter((_, i) => i !== fIdx),
                                })
                              }
                            >
                              Remove
                            </button>
                          </div>
                          <label className="field">
                            <span>Question</span>
                            <input
                              maxLength={160}
                              value={faq.question}
                              onChange={(e) =>
                                updateSection(selectedSection.id, {
                                  faqs: selectedSection.faqs.map((x, i) =>
                                    i === fIdx ? { ...x, question: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                          </label>
                          <label className="field">
                            <span>Answer</span>
                            <textarea
                              rows={2}
                              maxLength={500}
                              value={faq.answer}
                              onChange={(e) =>
                                updateSection(selectedSection.id, {
                                  faqs: selectedSection.faqs.map((x, i) =>
                                    i === fIdx ? { ...x, answer: e.target.value } : x,
                                  ),
                                })
                              }
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* CUSTOM CTA BANNER INSPECTOR */}
                  {selectedSection.type === 'CTA_BANNER' && (
                    <div className="grid gap-2.5">
                      <div>
                        <span className="tk-lbl">Banner background tone</span>
                        <div className="seg sm">
                          {(['ACCENT', 'DARK', 'LIGHT'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              className={selectedSection.tone === t ? 'active' : ''}
                              onClick={() => updateSection(selectedSection.id, { tone: t })}
                            >
                              {t === 'ACCENT' ? 'Accent' : t === 'DARK' ? 'Dark' : 'Light'}
                            </button>
                          ))}
                        </div>
                      </div>
                      <label className="field">
                        <span>Eyebrow</span>
                        <input
                          maxLength={80}
                          value={selectedSection.eyebrow}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { eyebrow: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Headline</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                        />
                      </label>
                      <label className="field">
                        <span>Description</span>
                        <textarea
                          rows={2}
                          maxLength={320}
                          value={selectedSection.subtitle}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { subtitle: e.target.value })
                          }
                        />
                      </label>
                      <div className="grid2">
                        <label className="field">
                          <span>Button Label</span>
                          <input
                            maxLength={40}
                            value={selectedSection.ctaLabel}
                            onChange={(e) =>
                              updateSection(selectedSection.id, { ctaLabel: e.target.value })
                            }
                          />
                        </label>
                        <label className="field">
                          <span>Button Link</span>
                          <input
                            maxLength={300}
                            value={selectedSection.ctaHref}
                            onChange={(e) =>
                              updateSection(selectedSection.id, { ctaHref: e.target.value })
                            }
                            placeholder="/menu, /reservations, or https://…"
                          />
                        </label>
                      </div>
                    </div>
                  )}

                  {/* LOCATION_HOURS INSPECTOR */}
                  {selectedSection.type === 'LOCATION_HOURS' && (
                    <div className="grid gap-2.5">
                      <label className="field">
                        <span>Section Title</span>
                        <input
                          maxLength={120}
                          value={selectedSection.title}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { title: e.target.value })
                          }
                          placeholder="Visit & Opening Hours"
                        />
                      </label>
                      <label className="field">
                        <span>Subtitle</span>
                        <input
                          maxLength={320}
                          value={selectedSection.subtitle}
                          onChange={(e) =>
                            updateSection(selectedSection.id, { subtitle: e.target.value })
                          }
                        />
                      </label>
                      <p className="text-[12px] text-stone">
                        Automatically pulls live address, phone &amp; hours from Settings &amp;
                        Hours tabs.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Header, Announcement Bar & Brand */}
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
                    <span>Link Text (optional)</span>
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

              <ImageUploadField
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

          {/* TAB 3: Colours, Typography & Corner Shape */}
          {studioTab === 'design' && (
            <div className="studio-pane">
              <div>
                <span className="tk-lbl">Font Pairing</span>
                <div className="grid gap-1.5">
                  {FONT_OPTIONS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        setSiteConfig((prev) => ({ ...prev, fontPairing: f.id }))
                      }
                      className={`p-2.5 rounded-[4px] border text-left transition-colors ${
                        (siteConfig.fontPairing ?? 'EDITORIAL_SERIF') === f.id
                          ? 'border-crimson bg-canvas'
                          : 'border-line bg-white hover:border-ink'
                      }`}
                    >
                      <div className="text-[13px] font-semibold text-ink">{f.name}</div>
                      <div className="text-[11.5px] text-stone">{f.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="tk-lbl">Button &amp; Card Corner Style</span>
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
                        onClick={() => setThemeTokens({ ...preset.tokens })}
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

          {/* TAB 4: Full Story Page & Principles */}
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

              <ImageUploadField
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

              <ImageUploadField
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
              Live Interactive Preview ·{' '}
              <span className="text-stone font-normal">
                {viewport === 'desktop' ? 'Desktop' : viewport === 'tablet' ? 'Tablet (768px)' : 'Mobile (390px)'}
              </span>
            </span>
            <span className="text-[11.5px] text-stone">
              Click any section below to edit it
            </span>
          </div>

          <div className="studio-preview-stage">
            <div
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
                  <div className="flex items-center gap-4 text-[11.5px] font-semibold">
                    <span>Home</span>
                    <span>Menu</span>
                    <span>Book</span>
                    <span>Story</span>
                  </div>
                )}
              </button>

              {/* Live Sections Stack */}
              <div>
                {sections.map((sec) => {
                  if (!sec.visible) return null;
                  const isSel = selectedSection?.id === sec.id;
                  const selectMe = () => {
                    setStudioTab('sections');
                    setSelectedSectionId(sec.id);
                  };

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
                      {sec.type === 'HERO' && (
                        <div
                          className="p-6 border-b"
                          style={{
                            borderColor: themeTokens.line,
                            background:
                              siteConfig.layoutMode === 'SPLIT_HERO'
                                ? themeTokens.canvas
                                : themeTokens.ink,
                            color:
                              siteConfig.layoutMode === 'SPLIT_HERO' ? themeTokens.ink : '#fff',
                          }}
                        >
                          <div
                            className={`grid gap-4 items-center ${
                              siteConfig.layoutMode === 'SPLIT_HERO' && viewport !== 'mobile'
                                ? 'grid-cols-2'
                                : 'grid-cols-1'
                            }`}
                          >
                            <div>
                              <div
                                className="text-[10px] font-bold tracking-[0.12em] uppercase"
                                style={{
                                  color:
                                    siteConfig.layoutMode === 'SPLIT_HERO'
                                      ? themeTokens.crimson
                                      : '#E9E4DA',
                                }}
                              >
                                {siteConfig.heroEyebrow.trim() || 'Featured Kitchen'}
                              </div>
                              <div
                                className="mt-1.5 leading-tight font-semibold"
                                style={{
                                  fontFamily: previewHeadingFont,
                                  fontSize: viewport === 'mobile' ? 22 : 28,
                                }}
                              >
                                {previewHeroTitle}
                              </div>
                              <p
                                className="text-[12.5px] mt-1.5"
                                style={{
                                  color:
                                    siteConfig.layoutMode === 'SPLIT_HERO'
                                      ? themeTokens.stone
                                      : '#D9D3C8',
                                }}
                              >
                                {previewHeroSub}
                              </p>
                              <div className="flex flex-wrap gap-2 mt-4">
                                <span
                                  className="px-3.5 py-2 text-[12px] font-semibold text-white"
                                  style={{
                                    background: themeTokens.crimson,
                                    borderRadius: previewRadiusPx,
                                  }}
                                >
                                  {previewPrimaryCta}
                                </span>
                                <span
                                  className="px-3.5 py-2 text-[12px] font-semibold border"
                                  style={{
                                    borderColor:
                                      siteConfig.layoutMode === 'SPLIT_HERO'
                                        ? themeTokens.ink
                                        : '#fff',
                                    borderRadius: previewRadiusPx,
                                  }}
                                >
                                  {previewSecondaryCta}
                                </span>
                              </div>
                            </div>

                            {siteConfig.layoutMode === 'SPLIT_HERO' && (
                              <div
                                className="h-[140px] border overflow-hidden flex items-center justify-center"
                                style={{
                                  borderColor: themeTokens.line,
                                  background: themeTokens.linen,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                {siteConfig.heroImageUrl ? (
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
                                    Hero food photo
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      )}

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
                                style={{ fontFamily: previewHeadingFont }}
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
                                style={{ fontFamily: previewHeadingFont }}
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
                            style={{ fontFamily: previewHeadingFont }}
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
                            style={{ fontFamily: previewHeadingFont }}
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
                              style={{ fontFamily: previewHeadingFont }}
                            >
                              {sec.title.trim() || 'Reserve your table'}
                            </div>
                            <div className="text-[11.5px] opacity-80">
                              {sec.subtitle.trim() || 'Live floor plan & instant confirmation'}
                            </div>
                          </div>
                          <span
                            className="px-3 py-1.5 text-[11.5px] font-semibold border border-white shrink-0"
                            style={{ borderRadius: previewRadiusPx }}
                          >
                            {previewSecondaryCta}
                          </span>
                        </div>
                      )}

                      {sec.type === 'GALLERY' && (
                        <div
                          className="p-5 border-b"
                          style={{ borderColor: themeTokens.line, background: themeTokens.linen }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2.5"
                            style={{ fontFamily: previewHeadingFont }}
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
                              ? sec.photos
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
                          style={{ borderColor: themeTokens.line, background: themeTokens.canvas }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2.5"
                            style={{ fontFamily: previewHeadingFont }}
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
                                  background: themeTokens.white,
                                  borderColor: themeTokens.line,
                                  borderRadius: previewRadiusPx,
                                }}
                              >
                                <div style={{ color: themeTokens.crimson }}>
                                  {'★'.repeat(rev.rating)}
                                </div>
                                <p className="mt-1">“{rev.quote || 'Great food'}”</p>
                                <div
                                  className="mt-1.5 text-[11px] font-semibold"
                                  style={{ color: themeTokens.stone }}
                                >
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
                          style={{ borderColor: themeTokens.line, background: themeTokens.linen }}
                        >
                          <div
                            className="text-[17px] font-semibold mb-2"
                            style={{ fontFamily: previewHeadingFont }}
                          >
                            {sec.title.trim() || 'Frequently Asked Questions'}
                          </div>
                          <div className="grid gap-1.5">
                            {sec.faqs.slice(0, 3).map((faq, i) => (
                              <div
                                key={i}
                                className="p-2.5 border text-[12px] font-semibold"
                                style={{
                                  background: themeTokens.white,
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
                                style={{ fontFamily: previewHeadingFont }}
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
                                borderRadius: previewRadiusPx,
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
                          style={{ borderColor: themeTokens.line, background: themeTokens.linen }}
                        >
                          <div
                            className="text-[17px] font-semibold"
                            style={{ fontFamily: previewHeadingFont }}
                          >
                            {sec.title.trim() || 'Location & Opening Hours'}
                          </div>
                          <div
                            className="text-[12px] mt-1"
                            style={{ color: themeTokens.stone }}
                          >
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
