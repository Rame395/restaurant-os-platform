'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  getDefaultHeroElements,
  type MenuCategoryPublic,
  type PublicSettingsResponse,
} from '@shabankyo/shared';
import { ArtworkFrame } from './ArtworkFrame';
import { HeroThreeEnhancement } from './HeroThreeEnhancement';

interface DynamicHeroProps {
  settings: PublicSettingsResponse;
  menuStats: { dishCount: number; tableCount: number; availableTablesTonight: number };
  categories: MenuCategoryPublic[];
  defaultEyebrow: string;
  defaultTitle: string;
  defaultSubtitle: string;
  defaultPrimaryCta: string;
  defaultSecondaryCta: string;
}

function safeHref(raw: string | undefined, fallback = '/menu'): string {
  const t = (raw ?? '').trim();
  if (!t) return fallback;
  if (t.startsWith('/') && !t.startsWith('//')) return t;
  if (/^https?:\/\/\S+$/i.test(t)) return t;
  return fallback;
}

function HeroAction({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className: string;
}) {
  const targetHref = safeHref(href, '/menu');
  if (/^https?:\/\//i.test(targetHref)) {
    return (
      <a href={targetHref} target="_blank" rel="noreferrer" className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link href={targetHref} className={className}>
      {label}
    </Link>
  );
}

function HighlightedText({ text, highlight }: { text: string; highlight: string }) {
  const word = highlight.trim();
  if (!word) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(word.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <span className="hero-hl">{text.slice(idx, idx + word.length)}</span>
      {text.slice(idx + word.length)}
    </>
  );
}

export function DynamicHero({
  settings,
  menuStats,
  categories,
  defaultEyebrow,
  defaultTitle,
  defaultSubtitle,
  defaultPrimaryCta,
  defaultSecondaryCta,
}: DynamicHeroProps) {
  const router = useRouter();
  const [searchText, setSearchText] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);
  const [videoPaused, setVideoPaused] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const site = settings.siteConfig;
  const flags = settings.featureFlags;
  const mode = site?.layoutMode ?? 'EDITORIAL';
  const hc = site?.heroConfig;

  const elements =
    hc?.elements && hc.elements.length > 0 ? hc.elements : getDefaultHeroElements(mode);

  const eyebrow = site?.heroEyebrow?.trim() || defaultEyebrow;
  const heroTitle = site?.heroTitle?.trim() || defaultTitle;
  const heroSubtitle = site?.heroSubtitle?.trim() || defaultSubtitle;
  const primaryCtaLabel = site?.primaryCtaLabel?.trim() || defaultPrimaryCta;
  const secondaryCtaLabel = site?.secondaryCtaLabel?.trim() || defaultSecondaryCta;

  const primaryHref = hc?.primaryCtaHref?.trim() || '/menu';
  const secondaryHref = hc?.secondaryCtaHref?.trim() || '/reservations';

  const alignCenter = hc?.align === 'CENTER' || mode === 'CENTERED_LUXURY';
  const isDarkSurface =
    mode === 'EDITORIAL' || mode === 'SLIDESHOW' || mode === 'EXPRESS_MENU';
  const scrimAlpha = Math.max(0.15, Math.min(0.85, (hc?.scrimOpacity ?? 58) / 100));
  const focalObjPos =
    hc?.focalPoint === 'TOP'
      ? 'center top'
      : hc?.focalPoint === 'BOTTOM'
        ? 'center bottom'
        : 'center center';
  const frameClass =
    hc?.frameStyle === 'RECTANGLE'
      ? 'dhero-frame-rect'
      : hc?.frameStyle === 'ARCH'
        ? 'dhero-frame-arch'
        : 'dhero-frame-soft';

  const slides = (hc?.gallerySlides ?? []).filter((s) => s.imageUrl.trim().length > 0);
  const activeSlides =
    slides.length > 0
      ? slides
      : site?.heroImageUrl
        ? [{ imageUrl: site.heroImageUrl, caption: heroTitle, badge: eyebrow }]
        : [];

  useEffect(() => {
    if (mode !== 'SLIDESHOW' || activeSlides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((i) => (i + 1) % activeSlides.length);
    }, 5200);
    return () => clearInterval(timer);
  }, [mode, activeSlides.length]);

  const toggleVideo = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play();
      setVideoPaused(false);
    } else {
      vid.pause();
      setVideoPaused(true);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard permission denials cleanly
    }
  };

  const trustBadges =
    hc?.trustBadges && hc.trustBadges.length > 0
      ? hc.trustBadges
      : [
          {
            label: `${menuStats.dishCount} freshly prepared dishes`,
            sublabel: '',
          },
          {
            label: `${menuStats.availableTablesTonight} tables available tonight`,
            sublabel: '',
          },
        ];

  const fallbackChips = [
    ...categories.slice(0, 4).map((c) => ({
      label: c.name,
      href: `/menu?cat=${encodeURIComponent(c.key)}`,
    })),
  ];
  const quickChips =
    hc?.quickChips && hc.quickChips.length > 0 ? hc.quickChips : fallbackChips;

  const spotlightVisible =
    elements.some((e) => e.type === 'SPOTLIGHT_CARD' && e.visible) &&
    Boolean(hc?.spotlight?.title?.trim() || hc?.spotlight?.enabled);

  const renderSpotlightCard = (compactFloat = false) => {
    const sp = hc?.spotlight;
    const title = sp?.title?.trim() || 'Signature House Special';
    const subtitle = sp?.subtitle?.trim() || 'Freshly prepared to order in our kitchen.';
    const priceLabel = sp?.priceLabel?.trim() || '';
    const imgUrl = sp?.imageUrl?.trim() || site?.heroImageUrl || null;
    return (
      <div className={`dhero-spotlight${compactFloat ? ' is-floating' : ''}`}>
        {imgUrl && (
          <img
            src={imgUrl}
            alt={title}
            className="dhero-spotlight-img"
            loading="lazy"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="dhero-spotlight-badge">{sp?.badge?.trim() || "Chef's Pick"}</span>
            {priceLabel && <span className="dhero-spotlight-price num">{priceLabel}</span>}
          </div>
          <div className="dhero-spotlight-title">{title}</div>
          {subtitle && <div className="dhero-spotlight-sub">{subtitle}</div>}
          <HeroAction
            href={sp?.ctaHref || '/menu'}
            label={`${sp?.ctaLabel?.trim() || 'Order now'} →`}
            className="dhero-spotlight-cta"
          />
        </div>
      </div>
    );
  };

  const renderMediaVisual = (aspectClass = 'dhero-media-box') => {
    if (hc?.videoUrl?.trim()) {
      return (
        <div className={`${aspectClass} ${frameClass}`}>
          <video
            ref={videoRef}
            src={hc.videoUrl}
            poster={hc.videoPosterUrl ?? site?.heroImageUrl ?? undefined}
            autoPlay
            muted
            loop
            playsInline
            style={{ objectPosition: focalObjPos }}
            className="dhero-media-el"
          />
          <button
            type="button"
            onClick={toggleVideo}
            className="dhero-vid-toggle"
            aria-label={videoPaused ? 'Play hero video' : 'Pause hero video'}
          >
            {videoPaused ? '▶ Play' : '❚❚ Pause'}
          </button>
        </div>
      );
    }

    return (
      <div className={`${aspectClass} ${frameClass}`}>
        <ArtworkFrame
          artKey="hero"
          label={heroTitle}
          imageUrl={site?.heroImageUrl}
          photoStyle="cover"
          className="hov dhero-art"
        />
      </div>
    );
  };

  const renderComposableElements = (options?: { skipInlineSpotlight?: boolean }) => (
    <div className={`dhero-stack${alignCenter ? ' is-center' : ''}`}>
      {elements.map((el) => {
        if (!el.visible) return null;

        switch (el.type) {
          case 'STATUS_PILL': {
            const pillText =
              hc?.statusPillText?.trim() ||
              (hc?.showLiveStatus !== false && menuStats.availableTablesTonight > 0
                ? `${eyebrow} · ${menuStats.availableTablesTonight} tables free tonight`
                : eyebrow);
            return (
              <div key={el.id} className="dhero-status-pill">
                <span className="dhero-status-dot" aria-hidden="true" />
                <span>{pillText}</span>
              </div>
            );
          }

          case 'HEADLINE':
            return (
              <h1 key={el.id} className="dhero-h1">
                <HighlightedText text={heroTitle} highlight={hc?.highlightWord ?? ''} />
              </h1>
            );

          case 'SUBTITLE':
            return (
              <p key={el.id} className="dhero-sub">
                {heroSubtitle}
              </p>
            );

          case 'SEARCH_BAR':
            return (
              <form
                key={el.id}
                className="dhero-search"
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = searchText.trim();
                  router.push(q ? `/menu?q=${encodeURIComponent(q)}` : '/menu');
                }}
              >
                <input
                  type="search"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={hc?.searchPlaceholder || 'Search dishes, curries, vegan…'}
                  aria-label="Search menu dishes"
                />
                <button type="submit" className="btn sm">
                  Search Menu
                </button>
              </form>
            );

          case 'CTAS': {
            const showSecondary =
              Boolean(secondaryCtaLabel.trim()) &&
              (secondaryHref !== '/reservations' || flags.reservations);
            return (
              <div key={el.id} className="dhero-ctas">
                <HeroAction href={primaryHref} label={primaryCtaLabel} className="btn" />
                {showSecondary && (
                  <HeroAction
                    href={secondaryHref}
                    label={secondaryCtaLabel}
                    className={isDarkSurface ? 'btn light' : 'btn ghost'}
                  />
                )}
              </div>
            );
          }

          case 'PROMO_RIBBON': {
            if (!hc?.promoRibbonText?.trim() && !hc?.promoRibbonCode?.trim()) return null;
            return (
              <div key={el.id} className="dhero-ribbon">
                <span>{hc.promoRibbonText}</span>
                {hc.promoRibbonCode?.trim() && (
                  <button
                    type="button"
                    className="dhero-ribbon-code"
                    onClick={() => void handleCopyCode(hc.promoRibbonCode)}
                  >
                    {copiedCode ? 'Copied ✓' : hc.promoRibbonCode}
                  </button>
                )}
              </div>
            );
          }

          case 'QUICK_CHIPS':
            if (quickChips.length === 0) return null;
            return (
              <div key={el.id} className="dhero-chips">
                {quickChips.map((chip, idx) => (
                  <Link
                    key={`${chip.href}-${idx}`}
                    href={safeHref(chip.href, '/menu')}
                    className="dhero-chip"
                  >
                    {chip.label}
                  </Link>
                ))}
              </div>
            );

          case 'TRUST_BADGES':
            if (trustBadges.length === 0) return null;
            return (
              <div key={el.id} className="dhero-badges">
                {trustBadges.map((b, idx) => (
                  <div key={idx} className="dhero-badge-pill">
                    <b>{b.label}</b>
                    {b.sublabel.trim() && <span>{b.sublabel}</span>}
                  </div>
                ))}
              </div>
            );

          case 'SPOTLIGHT_CARD':
            if (options?.skipInlineSpotlight) return null;
            if (!hc?.spotlight?.title?.trim() && !hc?.spotlight?.enabled) return null;
            return <Fragment key={el.id}>{renderSpotlightCard(false)}</Fragment>;

          default:
            return null;
        }
      })}
    </div>
  );

  /* ---------- TEMPLATE 1: BENTO COLLAGE ---------- */
  if (mode === 'BENTO_COLLAGE') {
    const side1 = activeSlides[1]?.imageUrl || site?.storyImage1Url || site?.heroImageUrl || null;
    const side2 = activeSlides[2]?.imageUrl || site?.storyImage2Url || site?.heroImageUrl || null;

    return (
      <div className="dhero-light dhero-bento">
        <div className={`wrap dhero-two-col${hc?.imageSide === 'LEFT' ? ' is-media-left' : ''}`}>
          <div>{renderComposableElements({ skipInlineSpotlight: true })}</div>
          <div className="dhero-bento-right">
            <div className="dhero-bento-grid">
              <div className="dhero-bento-main">{renderMediaVisual('dhero-media-fill')}</div>
              <div className="dhero-bento-sub">{
                <ArtworkFrame
                  artKey="bento-1"
                  label={activeSlides[1]?.caption || heroTitle}
                  imageUrl={side1}
                  photoStyle="cover"
                  className="hov dhero-art"
                />
              }</div>
              <div className="dhero-bento-sub">{
                <ArtworkFrame
                  artKey="bento-2"
                  label={activeSlides[2]?.caption || heroTitle}
                  imageUrl={side2}
                  photoStyle="cover"
                  className="hov dhero-art"
                />
              }</div>
            </div>
            {spotlightVisible && renderSpotlightCard(true)}
          </div>
        </div>
      </div>
    );
  }

  /* ---------- TEMPLATE 2: SPLIT SHOWCASE + FLOATING SPOTLIGHT ---------- */
  if (mode === 'SPLIT_HERO') {
    return (
      <div className="dhero-light dhero-split">
        <div className={`wrap dhero-two-col${hc?.imageSide === 'LEFT' ? ' is-media-left' : ''}`}>
          <div>{renderComposableElements({ skipInlineSpotlight: spotlightVisible })}</div>
          <div className="dhero-media-col">
            {renderMediaVisual('dhero-split-box')}
            {spotlightVisible && renderSpotlightCard(true)}
          </div>
        </div>
      </div>
    );
  }

  /* ---------- TEMPLATE 3: CENTERED FINE DINING ---------- */
  if (mode === 'CENTERED_LUXURY') {
    return (
      <div className="dhero-light dhero-centered">
        <div className="wrap">
          <div className="max-w-[760px] mx-auto">
            {renderComposableElements()}
          </div>
          <div className="mt-10">{renderMediaVisual('dhero-wide-box')}</div>
        </div>
      </div>
    );
  }

  /* ---------- TEMPLATE 4: INTERACTIVE SLIDESHOW ---------- */
  if (mode === 'SLIDESHOW') {
    const safeIdx = activeSlides.length > 0 ? slideIdx % activeSlides.length : 0;
    const currentSlide = activeSlides[safeIdx];

    return (
      <div className="hero dhero-poster dhero-slideshow">
        {hc?.videoUrl?.trim() ? (
          <video
            ref={videoRef}
            src={hc.videoUrl}
            poster={hc.videoPosterUrl ?? currentSlide?.imageUrl ?? undefined}
            autoPlay
            muted
            loop
            playsInline
            style={{ objectPosition: focalObjPos }}
            className="dhero-bg-video"
          />
        ) : currentSlide?.imageUrl ? (
          <img
            src={currentSlide.imageUrl}
            alt={currentSlide.caption || heroTitle}
            style={{ objectPosition: focalObjPos }}
            className="dhero-bg-img"
          />
        ) : (
          <ArtworkFrame artKey="hero" label="Hero artwork" photoStyle="cover" className="fill" />
        )}
        <div
          className="dhero-scrim"
          style={{
            background: `linear-gradient(90deg, rgba(16,15,14,${(scrimAlpha + 0.16).toFixed(2)}) 0%, rgba(16,15,14,${scrimAlpha.toFixed(2)}) 58%, rgba(16,15,14,${Math.max(0.15, scrimAlpha - 0.18).toFixed(2)}) 100%)`,
          }}
        />
        <div className="wrap" style={{ zIndex: 2 }}>
          {renderComposableElements()}
        </div>
        {activeSlides.length > 1 && (
          <div className="dhero-slide-controls">
            <button
              type="button"
              onClick={() =>
                setSlideIdx((i) => (i - 1 + activeSlides.length) % activeSlides.length)
              }
              aria-label="Previous slide"
            >
              ‹
            </button>
            <div className="dhero-slide-dots">
              {activeSlides.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={idx === safeIdx ? 'active' : ''}
                  aria-label={`Slide ${idx + 1}${s.caption ? `: ${s.caption}` : ''}`}
                  onClick={() => setSlideIdx(idx)}
                />
              ))}
            </div>
            {currentSlide?.caption && (
              <span className="dhero-slide-caption">{currentSlide.caption}</span>
            )}
            <button
              type="button"
              onClick={() => setSlideIdx((i) => (i + 1) % activeSlides.length)}
              aria-label="Next slide"
            >
              ›
            </button>
          </div>
        )}
      </div>
    );
  }

  /* ---------- TEMPLATE 5: EXPRESS ORDER-FIRST ---------- */
  if (mode === 'EXPRESS_MENU') {
    return (
      <div className="hero-express dhero-express">
        <div className="wrap">{renderComposableElements()}</div>
      </div>
    );
  }

  /* ---------- TEMPLATE 6 (DEFAULT): EDITORIAL POSTER (FULL-BLEED + VIDEO / CANVAS) ---------- */
  return (
    <div className="hero dhero-poster">
      {hc?.videoUrl?.trim() ? (
        <video
          ref={videoRef}
          src={hc.videoUrl}
          poster={hc.videoPosterUrl ?? site?.heroImageUrl ?? undefined}
          autoPlay
          muted
          loop
          playsInline
          style={{ objectPosition: focalObjPos }}
          className="dhero-bg-video"
        />
      ) : (
        <ArtworkFrame
          artKey="hero"
          label="Hero artwork"
          imageUrl={site?.heroImageUrl}
          photoStyle="cover"
          className="fill"
        />
      )}
      <div
        className="hero-scrim"
        style={{
          background: `linear-gradient(90deg, rgba(16,15,14,${Math.min(0.92, scrimAlpha + 0.14).toFixed(2)}) 0%, rgba(16,15,14,${scrimAlpha.toFixed(2)}) 55%, rgba(16,15,14,${Math.max(0.12, scrimAlpha - 0.24).toFixed(2)}) 100%)`,
        }}
      />
      <HeroThreeEnhancement
        enabled={settings.featureFlags.threeHero}
        tokens={settings.themeTokens}
      />
      <div className="wrap" style={{ zIndex: 2 }}>
        {renderComposableElements()}
      </div>
      {hc?.videoUrl?.trim() && (
        <button
          type="button"
          onClick={toggleVideo}
          className="dhero-vid-toggle is-poster"
          aria-label={videoPaused ? 'Play background video' : 'Pause background video'}
        >
          {videoPaused ? '▶ Play video' : '❚❚ Pause video'}
        </button>
      )}
    </div>
  );
}
