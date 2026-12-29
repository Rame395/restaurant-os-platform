'use client';

import { useEffect, useState } from 'react';
import {
  AdminSettingsResponseSchema,
  THEME_PRESETS,
  type AdminSettingsResponse,
  type HomeLayoutMode,
  type SiteConfig,
  type SiteHighlightCard,
  type SitePrinciple,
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

const LAYOUT_OPTIONS: Array<{
  mode: HomeLayoutMode;
  title: string;
  description: string;
}> = [
  {
    mode: 'EDITORIAL',
    title: 'Editorial Full-Bleed',
    description: 'Classic tall hero banner, highlights bar, marquee & story split',
  },
  {
    mode: 'SPLIT_HERO',
    title: 'Split Showcase',
    description: 'Light canvas 2-column hero with framed food photography on the right',
  },
  {
    mode: 'EXPRESS_MENU',
    title: 'Express Order-First',
    description: 'Compact top banner with Specials & Menu Categories raised immediately above',
  },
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
                onFlash(`Loaded ${label} (click Save Website & Theme to publish)`);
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

export function AdminWebsiteCustomizer({
  settings,
  mediaConfigured,
  onSaved,
  onFlash,
  onError,
}: AdminWebsiteCustomizerProps) {
  const [themeTokens, setThemeTokens] = useState<ThemeTokens>(settings.themeTokens);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(settings.siteConfig);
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
    setThemeTokens(settings.themeTokens);
    setSiteConfig(settings.siteConfig);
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

      const nextSiteConfig: SiteConfig = {
        ...siteConfig,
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
      onFlash('Saved public website design, theme & content');
    } catch (err) {
      onError(err);
    } finally {
      setSaving(false);
    }
  };

  const previewHeroTitle = siteConfig.heroTitle.trim() || `${settings.name} — Fresh from our kitchen`;
  const previewHeroSub = siteConfig.heroSubtitle.trim() || settings.tagline;
  const previewPrimaryCta = siteConfig.primaryCtaLabel.trim() || 'Order Online';

  return (
    <div className="grid gap-6">
      {/* 1. Live Brand Preview & Publish Bar */}
      <div className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="h3">Website &amp; Theme Customizer</h2>
            <p className="text-[13px] text-stone mt-0.5">
              Customize how <b>{settings.name}</b> looks to guests — layout mode, flat colour
              palette, logo, hero banner, highlights, story &amp; social links. Leave content fields
              blank to keep defaults.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a href="/" target="_blank" rel="noreferrer" className="btn ghost sm">
              Open Live Site ↗
            </a>
            <button
              type="button"
              className="btn sm"
              disabled={saving}
              onClick={() => void handleSave()}
            >
              {saving ? 'Saving…' : 'Save Website & Theme'}
            </button>
          </div>
        </div>

        {/* Live flat colour swatch & header preview */}
        <div
          className="rounded-[6px] p-4 grid gap-3"
          style={{
            backgroundColor: themeTokens.canvas,
            color: themeTokens.ink,
            border: `1px solid ${themeTokens.line}`,
          }}
        >
          <div
            className="flex flex-wrap items-center justify-between gap-3 pb-3"
            style={{ borderBottom: `1px solid ${themeTokens.line}` }}
          >
            <div className="flex items-center gap-2.5">
              <BrandLogo
                className="w-9 h-9"
                logoUrl={siteConfig.logoUrl}
                alt={settings.name}
              />
              <div>
                <div className="text-[14px] font-bold tracking-[0.08em] uppercase">
                  {settings.name}
                </div>
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.1em]"
                  style={{ color: themeTokens.stone }}
                >
                  {settings.tagline}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <span
                className="px-2 py-0.5 rounded-[3px]"
                style={{
                  backgroundColor: themeTokens.linen,
                  border: `1px solid ${themeTokens.line}`,
                }}
              >
                {siteConfig.layoutMode}
              </span>
              <span
                className="px-3 py-1 rounded-[4px] text-white"
                style={{ backgroundColor: themeTokens.crimson }}
              >
                {previewPrimaryCta}
              </span>
            </div>
          </div>

          <div className="grid gap-1">
            <span
              className="text-[10.5px] font-bold uppercase tracking-[0.14em]"
              style={{ color: themeTokens.crimson }}
            >
              {siteConfig.heroEyebrow.trim() || 'LIVE PREVIEW BANNER'}
            </span>
            <div className="font-serif text-[22px] font-bold leading-tight">
              {previewHeroTitle}
            </div>
            <div className="text-[13px]" style={{ color: themeTokens.stone }}>
              {previewHeroSub}
            </div>
          </div>
        </div>
      </div>

      {/* 2. Home Page Layout Mode */}
      <div className="panel">
        <h3 className="h3">Home Page Layout Mode</h3>
        <p className="text-[13px] text-stone mt-1 mb-4">
          Pick the hero and section arrangement that suits each restaurant best (takeaway-first vs.
          dine-in showcase).
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {LAYOUT_OPTIONS.map((opt) => {
            const selected = siteConfig.layoutMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() =>
                  setSiteConfig((prev) => ({ ...prev, layoutMode: opt.mode }))
                }
                className={`text-left p-3.5 rounded-[6px] border grid gap-2.5 transition-colors ${
                  selected
                    ? 'border-crimson bg-canvas'
                    : 'border-line bg-white hover:border-ink'
                }`}
              >
                {/* Flat CSS miniature wireframe */}
                <div className="h-[62px] border border-line rounded-[4px] bg-white p-1.5 grid gap-1">
                  {opt.mode === 'EDITORIAL' && (
                    <>
                      <div className="h-[34px] bg-ink rounded-[2px]" />
                      <div className="grid grid-cols-3 gap-1 h-[12px]">
                        <div className="bg-linen border border-line rounded-[2px]" />
                        <div className="bg-linen border border-line rounded-[2px]" />
                        <div className="bg-linen border border-line rounded-[2px]" />
                      </div>
                    </>
                  )}
                  {opt.mode === 'SPLIT_HERO' && (
                    <>
                      <div className="grid grid-cols-2 gap-1.5 h-[36px]">
                        <div className="bg-canvas border border-line rounded-[2px] p-1 grid content-center gap-1">
                          <div className="h-1.5 w-3/4 bg-ink rounded-[1px]" />
                          <div className="h-2 w-1/2 bg-crimson rounded-[1px]" />
                        </div>
                        <div className="bg-linen border border-line rounded-[2px]" />
                      </div>
                      <div className="h-[10px] bg-crimson rounded-[2px]" />
                    </>
                  )}
                  {opt.mode === 'EXPRESS_MENU' && (
                    <>
                      <div className="h-[18px] bg-ink rounded-[2px]" />
                      <div className="grid grid-cols-3 gap-1 h-[28px]">
                        <div className="bg-linen border border-line rounded-[2px]" />
                        <div className="bg-linen border border-line rounded-[2px]" />
                        <div className="bg-linen border border-line rounded-[2px]" />
                      </div>
                    </>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[14px] text-ink">{opt.title}</span>
                    {selected && (
                      <span className="text-[10.5px] font-bold px-2 py-0.5 rounded-[3px] bg-crimson text-white">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-stone mt-1">{opt.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Brand Logo, Theme Presets & Palette */}
      <div className="panel grid gap-5">
        <div>
          <h3 className="h3">Brand Logo &amp; Colour Palette</h3>
          <p className="text-[13px] text-stone mt-1">
            Apply a flat-colour theme preset in one click or customize individual CSS tokens.
          </p>
        </div>

        <div className="grid2" style={{ gap: 16, alignItems: 'start' }}>
          <ImageUploadField
            label="Brand Logo (Navbar, Footer &amp; Staff Bar)"
            hint="Square PNG, WebP or JPG works best (40×40px–256×256px)."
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
            <span>Cuisine Tags (JSON-LD &amp; SEO, comma-separated)</span>
            <input
              value={cuisineTagsText}
              onChange={(e) => setCuisineTagsText(e.target.value)}
              placeholder="e.g. Japanese, Thai, Chinese"
            />
          </label>
        </div>

        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block mb-2">
            One-Click Theme Presets
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {THEME_PRESETS.map((preset) => {
              const isSelected = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setThemeTokens(preset.tokens)}
                  className={`text-left p-3 rounded-[6px] border grid gap-1.5 ${
                    isSelected
                      ? 'border-crimson bg-canvas'
                      : 'border-line bg-white hover:border-ink'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[13px] text-ink">{preset.name}</span>
                    <span className="inline-flex items-center gap-1">
                      {[
                        preset.tokens.canvas,
                        preset.tokens.linen,
                        preset.tokens.crimson,
                        preset.tokens.ink,
                      ].map((hex, i) => (
                        <span
                          key={i}
                          className="w-4 h-4 rounded-[3px] border border-line"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-stone">{preset.description}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block mb-2">
            Fine-Tune Colours
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {TOKEN_FIELDS.map(({ key, label }) => (
              <label key={key} className="field">
                <span className="text-[11.5px]">{label}</span>
                <div className="flex items-center gap-1.5 border border-line rounded-[4px] bg-white px-2 h-[40px]">
                  <input
                    type="color"
                    value={themeTokens[key]}
                    onChange={(e) =>
                      setThemeTokens((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    className="w-6 h-6 border-0 bg-transparent p-0 cursor-pointer shrink-0"
                    style={{ height: 24, padding: 0 }}
                  />
                  <input
                    type="text"
                    value={themeTokens[key]}
                    onChange={(e) =>
                      setThemeTokens((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    className="text-[12px] font-mono w-full bg-transparent border-0 p-0 focus:outline-none"
                    style={{ height: 'auto', padding: 0, border: 0 }}
                  />
                </div>
              </label>
            ))}
          </div>
        </div>

        <div className="grid2" style={{ gap: 14 }}>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Footer Description</span>
            <input
              maxLength={240}
              value={siteConfig.footerBlurb}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, footerBlurb: e.target.value }))
              }
              placeholder="Short kitchen description shown in the footer (blank = tagline)"
            />
          </label>
          <label className="field">
            <span>Instagram URL</span>
            <input
              type="url"
              value={socialLinks.instagram ?? ''}
              onChange={(e) =>
                setSocialLinks((prev) => ({ ...prev, instagram: e.target.value || null }))
              }
              placeholder="https://instagram.com/..."
            />
          </label>
          <label className="field">
            <span>Facebook URL</span>
            <input
              type="url"
              value={socialLinks.facebook ?? ''}
              onChange={(e) =>
                setSocialLinks((prev) => ({ ...prev, facebook: e.target.value || null }))
              }
              placeholder="https://facebook.com/..."
            />
          </label>
          <label className="field">
            <span>TikTok URL</span>
            <input
              type="url"
              value={socialLinks.tiktok ?? ''}
              onChange={(e) =>
                setSocialLinks((prev) => ({ ...prev, tiktok: e.target.value || null }))
              }
              placeholder="https://tiktok.com/@..."
            />
          </label>
        </div>
      </div>

      {/* 4. Hero Banner & Section Toggles */}
      <div className="panel grid gap-4">
        <div>
          <h3 className="h3">Hero Banner &amp; Home Sections</h3>
          <p className="text-[13px] text-stone mt-1">
            Override the home headline, photo, button labels, ticker bar, and section visibility.
          </p>
        </div>

        <div className="grid2" style={{ gap: 14 }}>
          <label className="field">
            <span>Hero Eyebrow</span>
            <input
              maxLength={80}
              value={siteConfig.heroEyebrow}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, heroEyebrow: e.target.value }))
              }
              placeholder="e.g. WOOD-FIRED · FRESH DAILY"
            />
          </label>
          <label className="field">
            <span>Hero Headline</span>
            <input
              maxLength={120}
              value={siteConfig.heroTitle}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, heroTitle: e.target.value }))
              }
              placeholder="e.g. Three kitchens, one roof"
            />
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Hero Subtitle</span>
            <input
              maxLength={260}
              value={siteConfig.heroSubtitle}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, heroSubtitle: e.target.value }))
              }
              placeholder="Short pitch displayed beneath the headline"
            />
          </label>
          <label className="field">
            <span>Primary CTA Button (Order)</span>
            <input
              maxLength={40}
              value={siteConfig.primaryCtaLabel}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, primaryCtaLabel: e.target.value }))
              }
              placeholder="Default: Order now"
            />
          </label>
          <label className="field">
            <span>Secondary CTA Button (Book Table)</span>
            <input
              maxLength={40}
              value={siteConfig.secondaryCtaLabel}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, secondaryCtaLabel: e.target.value }))
              }
              placeholder="Default: Book a table"
            />
          </label>

          <div style={{ gridColumn: '1 / -1' }}>
            <ImageUploadField
              label="Hero Banner Photo"
              hint="Wide landscape photo recommended (1600×900px). Leave blank for default artwork."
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
          </div>

          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Scrolling Marquee Phrases (one per line, up to 8)</span>
            <textarea
              rows={3}
              value={marqueeText}
              onChange={(e) => setMarqueeText(e.target.value)}
              placeholder={'WOOD-FIRED GRILL\nHANDMADE DUMPLINGS\nOPEN DAILY 12–10'}
            />
          </label>
        </div>

        <div className="pt-2 border-t border-line">
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-stone block mb-2.5">
            Home Page Section Visibility
          </span>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['showHighlights', 'Highlights Strip'],
                ['showMarquee', 'Marquee Ticker'],
                ['showSpecials', 'Specials Grid'],
                ['showCategoriesStrip', 'Category Quick Pills'],
                ['showStatsRow', 'Story Stats Numbers'],
              ] as Array<[keyof Pick<SiteConfig, 'showHighlights' | 'showMarquee' | 'showSpecials' | 'showCategoriesStrip' | 'showStatsRow'>, string]>
            ).map(([key, label]) => {
              const checked = siteConfig[key];
              return (
                <label
                  key={key}
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-[5px] border text-[13px] font-semibold cursor-pointer ${
                    checked
                      ? 'border-ink bg-white text-ink'
                      : 'border-line bg-canvas text-stone'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) =>
                      setSiteConfig((prev) => ({ ...prev, [key]: e.target.checked }))
                    }
                  />
                  <span>{label}</span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. Highlights Strip Cards */}
      <div className="panel grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="h3">Highlights Strip Cards (0–4 cards)</h3>
            <p className="text-[13px] text-stone mt-0.5">
              Replaces the default 3 cuisine/city cards (Shanghai, Bangkok, Tokyo) on both Home and
              Story pages. Leave empty to use defaults.
            </p>
          </div>
          <button
            type="button"
            className="btn ghost sm"
            disabled={siteConfig.highlights.length >= 4}
            onClick={addHighlight}
          >
            + Add Highlight ({siteConfig.highlights.length}/4)
          </button>
        </div>

        {siteConfig.highlights.length === 0 ? (
          <div className="p-4 rounded-[4px] border border-line bg-canvas text-[13px] text-stone">
            No custom highlights configured — displaying the default 3 restaurant highlights.
          </div>
        ) : (
          <div className="grid gap-3">
            {siteConfig.highlights.map((card, idx) => (
              <div
                key={idx}
                className="p-4 rounded-[6px] border border-line bg-canvas grid gap-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-crimson">
                    Highlight Card #{idx + 1}
                  </span>
                  <div className="flex items-center gap-1.5">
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
                      Remove
                    </button>
                  </div>
                </div>

                <div className="grid2" style={{ gap: 12 }}>
                  <label className="field">
                    <span>Number / Eyebrow</span>
                    <input
                      maxLength={24}
                      value={card.eyebrow}
                      onChange={(e) => updateHighlight(idx, { eyebrow: e.target.value })}
                      placeholder="01"
                    />
                  </label>
                  <label className="field">
                    <span>Title *</span>
                    <input
                      maxLength={60}
                      value={card.title}
                      onChange={(e) => updateHighlight(idx, { title: e.target.value })}
                      placeholder="e.g. Robata Grill"
                    />
                  </label>
                  <label className="field" style={{ gridColumn: '1 / -1' }}>
                    <span>Short Subtitle</span>
                    <input
                      maxLength={180}
                      value={card.subtitle}
                      onChange={(e) => updateHighlight(idx, { subtitle: e.target.value })}
                      placeholder="Binchotan charcoal skewers &amp; small plates"
                    />
                  </label>
                  <label className="field" style={{ gridColumn: '1 / -1' }}>
                    <span>Story Page Description (optional)</span>
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={card.description}
                      onChange={(e) => updateHighlight(idx, { description: e.target.value })}
                      placeholder="Longer story blurb shown next to the photo on /story"
                    />
                  </label>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <ImageUploadField
                      label={`Highlight #${idx + 1} Photo (optional)`}
                      value={card.imageUrl}
                      uploading={uploadingKey === `hl-${idx}`}
                      mediaConfigured={mediaConfigured}
                      maxDim={1200}
                      onChange={(next) => updateHighlight(idx, { imageUrl: next })}
                      onUploadStart={() => setUploadingKey(`hl-${idx}`)}
                      onUploadEnd={() => setUploadingKey(null)}
                      onFlash={onFlash}
                      onError={onError}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 6. Our Story & Principles */}
      <div className="panel grid gap-4">
        <div>
          <h3 className="h3">Our Story &amp; Kitchen Principles</h3>
          <p className="text-[13px] text-stone mt-0.5">
            Customize the Home Story accordion, <code>/story</code> page narrative, photos, and
            principles.
          </p>
        </div>

        <div className="grid2" style={{ gap: 14 }}>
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
            <span>Story Headline</span>
            <input
              maxLength={140}
              value={siteConfig.storyTitle}
              onChange={(e) =>
                setSiteConfig((prev) => ({ ...prev, storyTitle: e.target.value }))
              }
              placeholder="e.g. Born from late-night street markets"
            />
          </label>
          <label className="field" style={{ gridColumn: '1 / -1' }}>
            <span>Story Paragraphs (separate paragraphs with a blank line, max 5)</span>
            <textarea
              rows={5}
              value={storyText}
              onChange={(e) => setStoryText(e.target.value)}
              placeholder="Paragraph 1 (shown before Read More)...&#10;&#10;Paragraph 2..."
            />
          </label>
          <ImageUploadField
            label="Story Tall Photo"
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
            label="Story Square Accent Photo"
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
        </div>

        <div className="pt-4 border-t border-line grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-bold uppercase tracking-[0.1em] text-stone">
              Kitchen Principles on /story (0–4)
            </span>
            <button
              type="button"
              className="btn ghost sm"
              disabled={siteConfig.principles.length >= 4}
              onClick={addPrinciple}
            >
              + Add Principle ({siteConfig.principles.length}/4)
            </button>
          </div>
          <div className="grid2" style={{ gap: 14 }}>
            <label className="field">
              <span>Principles Section Title</span>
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
              <span>Principles Lead Sentence</span>
              <input
                maxLength={300}
                value={siteConfig.principlesLead}
                onChange={(e) =>
                  setSiteConfig((prev) => ({ ...prev, principlesLead: e.target.value }))
                }
                placeholder="Short summary above your principle cards"
              />
            </label>
          </div>
          {siteConfig.principles.map((p, idx) => (
            <div key={idx} className="p-3 rounded-[4px] border border-line bg-canvas grid gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-stone">Principle #{idx + 1}</span>
                <button
                  type="button"
                  className="mini text-crimson"
                  onClick={() => removePrinciple(idx)}
                >
                  Remove
                </button>
              </div>
              <div className="grid2" style={{ gap: 10 }}>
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
            </div>
          ))}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            {saving ? 'Saving…' : 'Save Website & Theme'}
          </button>
        </div>
      </div>
    </div>
  );
}
