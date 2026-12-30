'use client';

import { useEffect, useState } from 'react';
import {
  getDefaultHeroElements,
  HeroConfigSchema,
  type HeroConfig,
  type HeroElementItem,
  type HeroElementType,
  type HeroFocalPoint,
  type HeroFrameStyle,
  type HomeLayoutMode,
  type SiteBlockAlign,
  type SiteConfig,
  type SiteImagePosition,
} from '@shabankyo/shared';
import { uploadAdminVideo } from '@/lib/media-upload';
import { StudioImageField } from './AdminMediaLibraryModal';

interface AdminHeroBuilderProps {
  restaurantName: string;
  tagline: string;
  siteConfig: SiteConfig;
  mediaConfigured: boolean;
  uploadingKey: string | null;
  setUploadingKey: (k: string | null) => void;
  selectedElementId: string | null;
  onSelectElement: (id: string | null) => void;
  onChangeSiteConfig: (updater: (prev: SiteConfig) => SiteConfig) => void;
  onPushHistory: () => void;
  onFlash: (msg: string) => void;
  onError: (err: unknown) => void;
}

const HERO_TEMPLATES: Array<{
  mode: HomeLayoutMode;
  title: string;
  desc: string;
  diagram: 'poster' | 'bento' | 'split' | 'center' | 'slides' | 'express';
}> = [
  { mode: 'EDITORIAL', title: 'Editorial Poster', desc: 'Full-bleed photo or video + dark scrim', diagram: 'poster' },
  { mode: 'BENTO_COLLAGE', title: 'Bento Collage', desc: 'Asymmetric 3-photo magazine grid', diagram: 'bento' },
  { mode: 'SPLIT_HERO', title: 'Split + Float Card', desc: '2-column canvas with dish spotlight', diagram: 'split' },
  { mode: 'CENTERED_LUXURY', title: 'Centered Luxury', desc: 'Symmetrical headline + wide frame', diagram: 'center' },
  { mode: 'SLIDESHOW', title: 'Photo Slideshow', desc: 'Multi-slide gallery with captions', diagram: 'slides' },
  { mode: 'EXPRESS_MENU', title: 'Express Order', desc: 'Search bar & quick menu chips first', diagram: 'express' },
];

const HERO_ELEMENT_META: Record<HeroElementType, { label: string; hint: string }> = {
  STATUS_PILL: { label: 'Live Status / Eyebrow Pill', hint: 'Top badge or tonight tables pill' },
  HEADLINE: { label: 'Display Headline', hint: 'Main H1 title + optional accent word' },
  SUBTITLE: { label: 'Subtitle / Tagline', hint: 'Short intro below the headline' },
  SEARCH_BAR: { label: 'Menu Search Bar', hint: 'Live search box jumping to /menu?q=…' },
  CTAS: { label: 'Action Buttons', hint: 'Primary & secondary hero buttons' },
  QUICK_CHIPS: { label: 'Quick Category Chips', hint: '1-click shortcuts to Starters, Deals…' },
  TRUST_BADGES: { label: 'Trust & Rating Badges', hint: 'e.g. 4.9★ Google, 100% Halal' },
  PROMO_RIBBON: { label: 'Promo Code Strip', hint: 'Click-to-copy voucher banner' },
  SPOTLIGHT_CARD: { label: 'Dish Spotlight Card', hint: 'Featured dish photo, price & order CTA' },
};

function TemplateMiniDiagram({ kind }: { kind: 'poster' | 'bento' | 'split' | 'center' | 'slides' | 'express' }) {
  if (kind === 'bento') {
    return (
      <div className="h-9 grid grid-cols-[1.1fr_1fr] gap-1">
        <div className="rounded-[2px] bg-linen p-1 flex flex-col justify-center gap-1">
          <span className="h-1.5 w-3/4 bg-ink/70 rounded-[1px]" />
          <span className="h-1.5 w-1/2 bg-crimson rounded-[1px]" />
        </div>
        <div className="grid grid-cols-2 grid-rows-2 gap-1">
          <span className="row-span-2 bg-stone/30 rounded-[2px]" />
          <span className="bg-stone/20 rounded-[2px]" />
          <span className="bg-stone/25 rounded-[2px]" />
        </div>
      </div>
    );
  }
  if (kind === 'split') {
    return (
      <div className="h-9 grid grid-cols-2 gap-1">
        <div className="rounded-[2px] bg-linen p-1 flex flex-col justify-center gap-1">
          <span className="h-1.5 w-4/5 bg-ink/70 rounded-[1px]" />
          <span className="h-1.5 w-1/2 bg-crimson rounded-[1px]" />
        </div>
        <div className="relative rounded-[2px] bg-stone/30">
          <span className="absolute bottom-0.5 left-0.5 h-2.5 w-7 bg-white border border-line rounded-[1px]" />
        </div>
      </div>
    );
  }
  if (kind === 'center') {
    return (
      <div className="h-9 grid grid-rows-[1fr_12px] gap-1">
        <div className="flex flex-col items-center justify-center gap-1">
          <span className="h-1.5 w-2/3 bg-ink/70 rounded-[1px]" />
          <span className="h-1 w-1/3 bg-crimson rounded-[1px]" />
        </div>
        <div className="rounded-[2px] bg-stone/30" />
      </div>
    );
  }
  if (kind === 'slides') {
    return (
      <div className="h-9 rounded-[2px] bg-ink/90 p-1.5 flex flex-col justify-between">
        <span className="h-1.5 w-2/3 bg-white/80 rounded-[1px]" />
        <div className="flex justify-center gap-1">
          <span className="h-1 w-3 bg-white rounded-full" />
          <span className="h-1 w-1 bg-white/50 rounded-full" />
          <span className="h-1 w-1 bg-white/50 rounded-full" />
        </div>
      </div>
    );
  }
  if (kind === 'express') {
    return (
      <div className="h-9 rounded-[2px] bg-ink p-1.5 flex flex-col justify-between">
        <span className="h-1.5 w-1/2 bg-white/80 rounded-[1px]" />
        <div className="h-2.5 w-full bg-white rounded-[2px]" />
      </div>
    );
  }
  return (
    <div className="h-9 rounded-[2px] bg-ink/90 p-1.5 flex flex-col justify-center gap-1">
      <span className="h-1.5 w-3/4 bg-white/85 rounded-[1px]" />
      <span className="h-1.5 w-1/3 bg-crimson rounded-[1px]" />
    </div>
  );
}

export function AdminHeroBuilder({
  restaurantName,
  tagline,
  siteConfig,
  mediaConfigured,
  uploadingKey,
  setUploadingKey,
  selectedElementId,
  onSelectElement,
  onChangeSiteConfig,
  onPushHistory,
  onFlash,
  onError,
}: AdminHeroBuilderProps) {
  const [openSection, setOpenSection] = useState<'templates' | 'elements' | 'media'>('templates');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const hc: HeroConfig = HeroConfigSchema.parse(siteConfig.heroConfig ?? {});
  const elements: HeroElementItem[] =
    hc.elements && hc.elements.length > 0
      ? hc.elements
      : getDefaultHeroElements(siteConfig.layoutMode);

  useEffect(() => {
    if (selectedElementId) {
      setOpenSection('elements');
    }
  }, [selectedElementId]);

  const updateHeroConfig = (patch: Partial<HeroConfig>) => {
    onChangeSiteConfig((prev) => ({
      ...prev,
      heroConfig: {
        ...HeroConfigSchema.parse(prev.heroConfig ?? {}),
        ...patch,
      },
    }));
  };

  const handleSelectTemplate = (mode: HomeLayoutMode) => {
    onPushHistory();
    const shouldRefreshDefaults = hc.elements.length === 0;
    onChangeSiteConfig((prev) => {
      const prevHc = HeroConfigSchema.parse(prev.heroConfig ?? {});
      const nextElements =
        shouldRefreshDefaults || mode === 'EXPRESS_MENU' || mode === 'BENTO_COLLAGE' || mode === 'SPLIT_HERO'
          ? getDefaultHeroElements(mode)
          : prevHc.elements;
      return {
        ...prev,
        layoutMode: mode,
        heroConfig: {
          ...prevHc,
          elements: nextElements,
          align: mode === 'CENTERED_LUXURY' ? 'CENTER' : prevHc.align === 'CENTER' ? 'LEFT' : prevHc.align,
        },
      };
    });
    onFlash(`Switched hero to "${HERO_TEMPLATES.find((t) => t.mode === mode)?.title ?? mode}"`);
  };

  const reorderElements = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    const fromIdx = elements.findIndex((e) => e.id === fromId);
    const toIdx = elements.findIndex((e) => e.id === toId);
    if (fromIdx === -1 || toIdx === -1) return;
    onPushHistory();
    const next = [...elements];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    updateHeroConfig({ elements: next });
  };

  const moveElementBy = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= elements.length) return;
    onPushHistory();
    const next = [...elements];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    updateHeroConfig({ elements: next });
  };

  const toggleElementVisible = (id: string) => {
    onPushHistory();
    updateHeroConfig({
      elements: elements.map((el) =>
        el.id === id ? { ...el, visible: !el.visible } : el,
      ),
    });
  };

  return (
    <div className="grid gap-2.5">
      {/* Accordion Card 1: Modern Hero Template */}
      <div className="border border-line rounded-[6px] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'templates' ? 'elements' : 'templates'))}
          className="w-full px-3 py-2.5 bg-canvas flex items-center justify-between gap-2 text-left"
        >
          <div>
            <div className="text-[12.5px] font-semibold text-ink">1. Hero Layout Template</div>
            <div className="text-[11px] text-stone">
              Active: {HERO_TEMPLATES.find((t) => t.mode === siteConfig.layoutMode)?.title ?? 'Editorial Poster'}
            </div>
          </div>
          <span className="text-[12px] font-semibold text-stone">
            {openSection === 'templates' ? '−' : '+'}
          </span>
        </button>

        {openSection === 'templates' && (
          <div className="p-3 border-t border-line studio-tpl-grid">
            {HERO_TEMPLATES.map((tpl) => {
              const active = siteConfig.layoutMode === tpl.mode;
              return (
                <button
                  key={tpl.mode}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl.mode)}
                  className={`studio-tpl-card${active ? ' active' : ''}`}
                >
                  <TemplateMiniDiagram kind={tpl.diagram} />
                  <div>
                    <div className="text-[12px] font-semibold text-ink">{tpl.title}</div>
                    <div className="text-[10.5px] text-stone leading-snug">{tpl.desc}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Accordion Card 2: Drag & Drop Hero Elements */}
      <div className="border border-line rounded-[6px] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'elements' ? 'media' : 'elements'))}
          className="w-full px-3 py-2.5 bg-canvas flex items-center justify-between gap-2 text-left"
        >
          <div>
            <div className="text-[12.5px] font-semibold text-ink">
              2. Drag &amp; Drop Hero Elements ({elements.filter((e) => e.visible).length}/{elements.length} on)
            </div>
            <div className="text-[11px] text-stone">
              Drag handles to reorder headline, search bar, CTAs, video card &amp; badges
            </div>
          </div>
          <span className="text-[12px] font-semibold text-stone">
            {openSection === 'elements' ? '−' : '+'}
          </span>
        </button>

        {openSection === 'elements' && (
          <div className="p-3 border-t border-line grid gap-1.5">
            {elements.map((el, idx) => {
              const meta = HERO_ELEMENT_META[el.type];
              const isOpen = selectedElementId === el.id;
              return (
                <div key={el.id} className="grid gap-1.5">
                  <div
                    draggable
                    onDragStart={(e) => {
                      setDraggingId(el.id);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (draggingId && draggingId !== el.id) setDragOverId(el.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverId === el.id) setDragOverId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggingId) reorderElements(draggingId, el.id);
                      setDraggingId(null);
                      setDragOverId(null);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDragOverId(null);
                    }}
                    className={`studio-sec-row${isOpen ? ' active' : ''}${
                      !el.visible ? ' is-hidden' : ''
                    }${dragOverId === el.id ? ' studio-drop-over' : ''}`}
                  >
                    <span className="studio-drag-handle" title="Drag to reorder">
                      ⋮⋮
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectElement(isOpen ? null : el.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="text-[12.5px] font-semibold text-ink truncate">
                        {meta.label}
                      </div>
                      <div className="text-[10.5px] text-stone truncate">{meta.hint}</div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        className="mini"
                        style={{ height: 24, padding: '0 5px' }}
                        disabled={idx === 0}
                        onClick={() => moveElementBy(idx, -1)}
                        aria-label={`Move ${meta.label} up`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="mini"
                        style={{ height: 24, padding: '0 5px' }}
                        disabled={idx === elements.length - 1}
                        onClick={() => moveElementBy(idx, 1)}
                        aria-label={`Move ${meta.label} down`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        className="mini"
                        style={{
                          height: 24,
                          padding: '0 6px',
                          color: el.visible ? 'var(--ok)' : 'var(--stone)',
                        }}
                        onClick={() => toggleElementVisible(el.id)}
                      >
                        {el.visible ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>

                  {/* Inline Element Content Editor when expanded */}
                  {isOpen && (
                    <div className="p-2.5 ml-3 rounded-[4px] border border-line bg-canvas grid gap-2">
                      {el.type === 'STATUS_PILL' && (
                        <>
                          <label className="field">
                            <span>Pill Text (blank = Eyebrow + live tables)</span>
                            <input
                              maxLength={80}
                              value={hc.statusPillText}
                              onChange={(e) => updateHeroConfig({ statusPillText: e.target.value })}
                              placeholder="e.g. Wood-Fired Kitchen · Walk-ins welcome"
                            />
                          </label>
                          <label className="flex items-center gap-2 text-[12px] font-medium">
                            <input
                              type="checkbox"
                              checked={hc.showLiveStatus}
                              onChange={(e) => updateHeroConfig({ showLiveStatus: e.target.checked })}
                            />
                            <span>Append live tonight table count automatically</span>
                          </label>
                        </>
                      )}

                      {el.type === 'HEADLINE' && (
                        <>
                          <label className="field">
                            <span>Main Hero Headline</span>
                            <input
                              maxLength={120}
                              value={siteConfig.heroTitle}
                              onChange={(e) =>
                                onChangeSiteConfig((p) => ({ ...p, heroTitle: e.target.value }))
                              }
                              placeholder={`Default: ${restaurantName}`}
                            />
                          </label>
                          <label className="field">
                            <span>Accent Highlight Word (optional)</span>
                            <input
                              maxLength={40}
                              value={hc.highlightWord}
                              onChange={(e) => updateHeroConfig({ highlightWord: e.target.value })}
                              placeholder="Word in headline to tint in brand accent"
                            />
                          </label>
                        </>
                      )}

                      {el.type === 'SUBTITLE' && (
                        <label className="field">
                          <span>Subtitle / Intro</span>
                          <textarea
                            rows={2}
                            maxLength={260}
                            value={siteConfig.heroSubtitle}
                            onChange={(e) =>
                              onChangeSiteConfig((p) => ({ ...p, heroSubtitle: e.target.value }))
                            }
                            placeholder={tagline}
                          />
                        </label>
                      )}

                      {el.type === 'SEARCH_BAR' && (
                        <label className="field">
                          <span>Menu Search Bar Placeholder</span>
                          <input
                            maxLength={80}
                            value={hc.searchPlaceholder}
                            onChange={(e) =>
                              updateHeroConfig({ searchPlaceholder: e.target.value })
                            }
                          />
                        </label>
                      )}

                      {el.type === 'CTAS' && (
                        <div className="grid gap-2">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="field">
                              <span>Primary Label</span>
                              <input
                                maxLength={40}
                                value={siteConfig.primaryCtaLabel}
                                onChange={(e) =>
                                  onChangeSiteConfig((p) => ({
                                    ...p,
                                    primaryCtaLabel: e.target.value,
                                  }))
                                }
                                placeholder="Order Online"
                              />
                            </label>
                            <label className="field">
                              <span>Primary Link</span>
                              <input
                                maxLength={300}
                                value={hc.primaryCtaHref}
                                onChange={(e) =>
                                  updateHeroConfig({ primaryCtaHref: e.target.value })
                                }
                                placeholder="/menu"
                              />
                            </label>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="field">
                              <span>Secondary Label</span>
                              <input
                                maxLength={40}
                                value={siteConfig.secondaryCtaLabel}
                                onChange={(e) =>
                                  onChangeSiteConfig((p) => ({
                                    ...p,
                                    secondaryCtaLabel: e.target.value,
                                  }))
                                }
                                placeholder="Book a Table"
                              />
                            </label>
                            <label className="field">
                              <span>Secondary Link</span>
                              <input
                                maxLength={300}
                                value={hc.secondaryCtaHref}
                                onChange={(e) =>
                                  updateHeroConfig({ secondaryCtaHref: e.target.value })
                                }
                                placeholder="/reservations"
                              />
                            </label>
                          </div>
                        </div>
                      )}

                      {el.type === 'PROMO_RIBBON' && (
                        <div className="grid grid-cols-[1.5fr_1fr] gap-2">
                          <label className="field">
                            <span>Promo Text</span>
                            <input
                              maxLength={120}
                              value={hc.promoRibbonText}
                              onChange={(e) =>
                                updateHeroConfig({ promoRibbonText: e.target.value })
                              }
                              placeholder="15% off first online order"
                            />
                          </label>
                          <label className="field">
                            <span>Copyable Code</span>
                            <input
                              maxLength={24}
                              value={hc.promoRibbonCode}
                              onChange={(e) =>
                                updateHeroConfig({ promoRibbonCode: e.target.value.toUpperCase() })
                              }
                              placeholder="WELCOME15"
                            />
                          </label>
                        </div>
                      )}

                      {el.type === 'QUICK_CHIPS' && (
                        <div className="grid gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-stone">
                              Category / Action Chips ({hc.quickChips.length}/6)
                            </span>
                            <button
                              type="button"
                              className="mini"
                              disabled={hc.quickChips.length >= 6}
                              onClick={() =>
                                updateHeroConfig({
                                  quickChips: [
                                    ...hc.quickChips,
                                    { label: 'Today’s Deals', href: '/menu?deals=1' },
                                  ],
                                })
                              }
                            >
                              + Add Chip
                            </button>
                          </div>
                          {hc.quickChips.length === 0 && (
                            <span className="text-[11px] text-stone">
                              Showing your top 4 live menu categories automatically. Click + Add Chip to customize.
                            </span>
                          )}
                          {hc.quickChips.map((ch, cIdx) => (
                            <div key={cIdx} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
                              <input
                                maxLength={36}
                                value={ch.label}
                                placeholder="Label"
                                onChange={(e) =>
                                  updateHeroConfig({
                                    quickChips: hc.quickChips.map((x, i) =>
                                      i === cIdx ? { ...x, label: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                              <input
                                maxLength={300}
                                value={ch.href}
                                placeholder="/menu?cat=starters"
                                onChange={(e) =>
                                  updateHeroConfig({
                                    quickChips: hc.quickChips.map((x, i) =>
                                      i === cIdx ? { ...x, href: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="mini text-crimson"
                                onClick={() =>
                                  updateHeroConfig({
                                    quickChips: hc.quickChips.filter((_, i) => i !== cIdx),
                                  })
                                }
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {el.type === 'TRUST_BADGES' && (
                        <div className="grid gap-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-stone">
                              Trust Badges ({hc.trustBadges.length}/4)
                            </span>
                            <button
                              type="button"
                              className="mini"
                              disabled={hc.trustBadges.length >= 4}
                              onClick={() =>
                                updateHeroConfig({
                                  trustBadges: [
                                    ...hc.trustBadges,
                                    { label: '★ 4.9 Google', sublabel: '420+ reviews' },
                                  ],
                                })
                              }
                            >
                              + Add Badge
                            </button>
                          </div>
                          {hc.trustBadges.map((b, bIdx) => (
                            <div key={bIdx} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 items-center">
                              <input
                                maxLength={60}
                                value={b.label}
                                placeholder="e.g. ★ 4.9 Google"
                                onChange={(e) =>
                                  updateHeroConfig({
                                    trustBadges: hc.trustBadges.map((x, i) =>
                                      i === bIdx ? { ...x, label: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                              <input
                                maxLength={40}
                                value={b.sublabel}
                                placeholder="Subtext"
                                onChange={(e) =>
                                  updateHeroConfig({
                                    trustBadges: hc.trustBadges.map((x, i) =>
                                      i === bIdx ? { ...x, sublabel: e.target.value } : x,
                                    ),
                                  })
                                }
                              />
                              <button
                                type="button"
                                className="mini text-crimson"
                                onClick={() =>
                                  updateHeroConfig({
                                    trustBadges: hc.trustBadges.filter((_, i) => i !== bIdx),
                                  })
                                }
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {el.type === 'SPOTLIGHT_CARD' && (
                        <div className="grid gap-2">
                          <div className="grid grid-cols-2 gap-2">
                            <label className="field">
                              <span>Card Badge</span>
                              <input
                                maxLength={40}
                                value={hc.spotlight.badge}
                                onChange={(e) =>
                                  updateHeroConfig({
                                    spotlight: { ...hc.spotlight, enabled: true, badge: e.target.value },
                                  })
                                }
                              />
                            </label>
                            <label className="field">
                              <span>Price Label</span>
                              <input
                                maxLength={24}
                                value={hc.spotlight.priceLabel}
                                onChange={(e) =>
                                  updateHeroConfig({
                                    spotlight: {
                                      ...hc.spotlight,
                                      enabled: true,
                                      priceLabel: e.target.value,
                                    },
                                  })
                                }
                                placeholder="£12.99"
                              />
                            </label>
                          </div>
                          <label className="field">
                            <span>Dish / Offer Title</span>
                            <input
                              maxLength={80}
                              value={hc.spotlight.title}
                              onChange={(e) =>
                                updateHeroConfig({
                                  spotlight: { ...hc.spotlight, enabled: true, title: e.target.value },
                                })
                              }
                              placeholder="Jhol Momo Tasting Platter"
                            />
                          </label>
                          <label className="field">
                            <span>Short Note</span>
                            <input
                              maxLength={120}
                              value={hc.spotlight.subtitle}
                              onChange={(e) =>
                                updateHeroConfig({
                                  spotlight: {
                                    ...hc.spotlight,
                                    enabled: true,
                                    subtitle: e.target.value,
                                  },
                                })
                              }
                            />
                          </label>
                          <StudioImageField
                            label="Spotlight Dish Photo"
                            value={hc.spotlight.imageUrl}
                            uploading={uploadingKey === 'hero-spotlight'}
                            mediaConfigured={mediaConfigured}
                            maxDim={900}
                            onChange={(next) =>
                              updateHeroConfig({
                                spotlight: { ...hc.spotlight, enabled: true, imageUrl: next },
                              })
                            }
                            onUploadStart={() => setUploadingKey('hero-spotlight')}
                            onUploadEnd={() => setUploadingKey(null)}
                            onFlash={onFlash}
                            onError={onError}
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <label className="field">
                              <span>CTA Text</span>
                              <input
                                maxLength={32}
                                value={hc.spotlight.ctaLabel}
                                onChange={(e) =>
                                  updateHeroConfig({
                                    spotlight: {
                                      ...hc.spotlight,
                                      enabled: true,
                                      ctaLabel: e.target.value,
                                    },
                                  })
                                }
                              />
                            </label>
                            <label className="field">
                              <span>CTA Link</span>
                              <input
                                maxLength={300}
                                value={hc.spotlight.ctaHref}
                                onChange={(e) =>
                                  updateHeroConfig({
                                    spotlight: {
                                      ...hc.spotlight,
                                      enabled: true,
                                      ctaHref: e.target.value,
                                    },
                                  })
                                }
                              />
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Accordion Card 3: Media, Background Video & Frame Polish */}
      <div className="border border-line rounded-[6px] bg-white overflow-hidden">
        <button
          type="button"
          onClick={() => setOpenSection((s) => (s === 'media' ? 'templates' : 'media'))}
          className="w-full px-3 py-2.5 bg-canvas flex items-center justify-between gap-2 text-left"
        >
          <div>
            <div className="text-[12.5px] font-semibold text-ink">
              3. Hero Photo, Video Loop &amp; Visual Style
            </div>
            <div className="text-[11px] text-stone">
              {hc.videoUrl ? 'Background video active' : siteConfig.heroImageUrl ? 'Hero photo set' : 'Default artwork'} · Scrim {hc.scrimOpacity}%
            </div>
          </div>
          <span className="text-[12px] font-semibold text-stone">
            {openSection === 'media' ? '−' : '+'}
          </span>
        </button>

        {openSection === 'media' && (
          <div className="p-3 border-t border-line grid gap-3">
            <StudioImageField
              label="Primary Hero Photo"
              value={siteConfig.heroImageUrl}
              uploading={uploadingKey === 'hero'}
              mediaConfigured={mediaConfigured}
              maxDim={1600}
              onChange={(next) =>
                onChangeSiteConfig((prev) => ({ ...prev, heroImageUrl: next }))
              }
              onUploadStart={() => setUploadingKey('hero')}
              onUploadEnd={() => setUploadingKey(null)}
              onFlash={onFlash}
              onError={onError}
            />

            {/* Video Upload / URL Block */}
            <div className="p-2.5 rounded-[4px] border border-line bg-canvas grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-ink">
                  Hero Ambient Video (MP4 / WebM)
                </span>
                <span className="text-[10.5px] text-stone">Muted auto-loop</span>
              </div>
              <div className="flex gap-2 items-center">
                <input
                  value={hc.videoUrl ?? ''}
                  onChange={(e) =>
                    updateHeroConfig({
                      videoUrl: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                  placeholder="https://…kitchen-loop.mp4 or upload MP4/WebM"
                  className="min-w-0 flex-1"
                />
                <label className="btn ghost sm shrink-0 cursor-pointer">
                  {uploadingKey === 'hero-video' ? 'Uploading…' : 'Upload MP4'}
                  <input
                    type="file"
                    accept="video/mp4,video/webm"
                    className="sr-only"
                    disabled={uploadingKey === 'hero-video'}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setUploadingKey('hero-video');
                      try {
                        const uploaded = await uploadAdminVideo(file);
                        updateHeroConfig({ videoUrl: uploaded.url });
                        onFlash('Uploaded hero video to S3 CDN (click Save & Publish)');
                      } catch (err) {
                        onError(err);
                      } finally {
                        setUploadingKey(null);
                      }
                    }}
                  />
                </label>
                {hc.videoUrl && (
                  <button
                    type="button"
                    className="mini"
                    onClick={() => updateHeroConfig({ videoUrl: null })}
                  >
                    Clear
                  </button>
                )}
              </div>
              {hc.videoUrl && (
                <StudioImageField
                  label="Video Fallback Poster Image"
                  value={hc.videoPosterUrl}
                  uploading={uploadingKey === 'hero-poster'}
                  mediaConfigured={mediaConfigured}
                  maxDim={1400}
                  onChange={(next) => updateHeroConfig({ videoPosterUrl: next })}
                  onUploadStart={() => setUploadingKey('hero-poster')}
                  onUploadEnd={() => setUploadingKey(null)}
                  onFlash={onFlash}
                  onError={onError}
                />
              )}
            </div>

            {/* Visual Sliders & Alignment */}
            <div className="grid grid-cols-2 gap-2">
              <label className="field">
                <span>Text Alignment</span>
                <select
                  value={hc.align}
                  onChange={(e) => updateHeroConfig({ align: e.target.value as SiteBlockAlign })}
                >
                  <option value="LEFT">Left Aligned</option>
                  <option value="CENTER">Centered</option>
                </select>
              </label>
              <label className="field">
                <span>Media Position</span>
                <select
                  value={hc.imageSide}
                  onChange={(e) =>
                    updateHeroConfig({ imageSide: e.target.value as SiteImagePosition })
                  }
                >
                  <option value="RIGHT">Photo / Bento on Right</option>
                  <option value="LEFT">Photo / Bento on Left</option>
                </select>
              </label>
              <label className="field">
                <span>Photo Frame Shape</span>
                <select
                  value={hc.frameStyle}
                  onChange={(e) =>
                    updateHeroConfig({ frameStyle: e.target.value as HeroFrameStyle })
                  }
                >
                  <option value="SOFT">Soft Corners</option>
                  <option value="RECTANGLE">Crisp Sharp</option>
                  <option value="ARCH">Arch Window</option>
                </select>
              </label>
              <label className="field">
                <span>Photo / Video Focus</span>
                <select
                  value={hc.focalPoint}
                  onChange={(e) =>
                    updateHeroConfig({ focalPoint: e.target.value as HeroFocalPoint })
                  }
                >
                  <option value="CENTER">Center</option>
                  <option value="TOP">Top</option>
                  <option value="BOTTOM">Bottom</option>
                </select>
              </label>
            </div>

            <label className="field">
              <div className="flex justify-between">
                <span>Dark Overlay Scrim</span>
                <span className="num text-stone">{hc.scrimOpacity}%</span>
              </div>
              <input
                type="range"
                min={15}
                max={85}
                value={hc.scrimOpacity}
                onChange={(e) => updateHeroConfig({ scrimOpacity: Number(e.target.value) })}
              />
            </label>

            {/* Collage & Slideshow Photos */}
            <div className="pt-2 border-t border-line grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-semibold text-ink">
                  Collage &amp; Slideshow Photos ({hc.gallerySlides.length}/5)
                </span>
                <button
                  type="button"
                  className="btn ghost sm"
                  disabled={hc.gallerySlides.length >= 5}
                  onClick={() =>
                    updateHeroConfig({
                      gallerySlides: [
                        ...hc.gallerySlides,
                        { imageUrl: '', caption: '', badge: '' },
                      ],
                    })
                  }
                >
                  + Add Slide Photo
                </button>
              </div>
              {hc.gallerySlides.map((slide, sIdx) => (
                <div key={sIdx} className="p-2 rounded-[4px] border border-line bg-canvas grid gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold">Slide #{sIdx + 1}</span>
                    <button
                      type="button"
                      className="mini text-crimson"
                      onClick={() =>
                        updateHeroConfig({
                          gallerySlides: hc.gallerySlides.filter((_, i) => i !== sIdx),
                        })
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <StudioImageField
                    label="Photo"
                    value={slide.imageUrl || null}
                    uploading={uploadingKey === `hslide-${sIdx}`}
                    mediaConfigured={mediaConfigured}
                    maxDim={1400}
                    onChange={(next) =>
                      updateHeroConfig({
                        gallerySlides: hc.gallerySlides.map((x, i) =>
                          i === sIdx ? { ...x, imageUrl: next ?? '' } : x,
                        ),
                      })
                    }
                    onUploadStart={() => setUploadingKey(`hslide-${sIdx}`)}
                    onUploadEnd={() => setUploadingKey(null)}
                    onFlash={onFlash}
                    onError={onError}
                  />
                  <label className="field">
                    <span>Caption (shown in Slideshow)</span>
                    <input
                      maxLength={120}
                      value={slide.caption}
                      onChange={(e) =>
                        updateHeroConfig({
                          gallerySlides: hc.gallerySlides.map((x, i) =>
                            i === sIdx ? { ...x, caption: e.target.value } : x,
                          ),
                        })
                      }
                    />
                  </label>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
