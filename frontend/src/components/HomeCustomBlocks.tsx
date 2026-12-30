import Link from 'next/link';
import type { HomeSectionBlock, OpeningHoursItem, PublicSettingsResponse } from '@shabankyo/shared';
import { HomeFaqAccordion } from './HomeFaqAccordion';

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function safeBlockHref(raw: string | undefined, fallback = '/menu'): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  return fallback;
}

function getSectionClasses(
  block: HomeSectionBlock,
  defaultSurface: 'canvas' | 'linen' = 'canvas',
): string {
  const surfaceClass =
    block.surface === 'CANVAS'
      ? 'cms-surf-canvas'
      : block.surface === 'LINEN'
        ? 'cms-surf-linen'
        : block.surface === 'DARK'
          ? 'cms-surf-dark'
          : block.surface === 'ACCENT'
            ? 'cms-surf-accent'
            : defaultSurface === 'linen'
              ? 'cms-surf-linen'
              : 'cms-surf-canvas';

  const padClass =
    block.spacing === 'COMPACT'
      ? 'cms-pad-compact'
      : block.spacing === 'SPACIOUS'
        ? 'cms-pad-spacious'
        : 'cms-pad-normal';

  const alignClass = block.align === 'CENTER' ? 'cms-align-center' : '';

  return ['sec', surfaceClass, padClass, alignClass].filter(Boolean).join(' ');
}

function ActionButton({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className: string;
}) {
  const safeHref = safeBlockHref(href, '/menu');
  const isExternal = /^https?:\/\//i.test(safeHref);
  if (isExternal) {
    return (
      <a href={safeHref} target="_blank" rel="noreferrer" className={className}>
        {label}
      </a>
    );
  }
  return (
    <Link href={safeHref} className={className}>
      {label}
    </Link>
  );
}

export function HomeGallerySection({ block }: { block: HomeSectionBlock }) {
  const photos = (block.photos ?? []).filter((p) => p.imageUrl.trim().length > 0);
  if (photos.length === 0) return null;
  const cols = block.columns === 2 || block.columns === 4 ? block.columns : 3;

  return (
    <div className={getSectionClasses(block, 'linen')}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            <h2 className="h2">{block.title.trim() || 'Inside our kitchen & dining room'}</h2>
            {block.subtitle.trim() && <p className="lead mt-2">{block.subtitle}</p>}
          </div>
        </div>

        <div className={`cms-gallery-grid cols-${cols}`}>
          {photos.map((photo, idx) => (
            <figure key={`${photo.imageUrl.slice(0, 32)}-${idx}`} className="cms-gallery-card">
              <div className="cms-gallery-img-wrap">
                <img
                  src={photo.imageUrl}
                  alt={photo.caption.trim() || block.title || `Gallery photo ${idx + 1}`}
                  loading="lazy"
                />
              </div>
              {photo.caption.trim() && (
                <figcaption className="cms-gallery-cap">{photo.caption}</figcaption>
              )}
            </figure>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeTestimonialsSection({ block }: { block: HomeSectionBlock }) {
  const reviews = (block.testimonials ?? []).filter(
    (t) => t.author.trim().length > 0 && t.quote.trim().length > 0,
  );
  if (reviews.length === 0) return null;

  return (
    <div className={getSectionClasses(block, 'canvas')}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            <h2 className="h2">{block.title.trim() || 'What our guests say'}</h2>
            {block.subtitle.trim() && <p className="lead mt-2">{block.subtitle}</p>}
          </div>
        </div>

        <div className="cms-quotes-grid">
          {reviews.map((rev, idx) => (
            <article key={`${rev.author}-${idx}`} className="cms-quote-card">
              <div>
                <div className="cms-quote-stars" aria-label={`${rev.rating} out of 5 stars`}>
                  {'★'.repeat(Math.max(1, Math.min(5, rev.rating)))}
                </div>
                <p className="cms-quote-text mt-3">“{rev.quote}”</p>
              </div>
              <div className="cms-quote-author">
                <b>{rev.author}</b>
                {rev.source.trim() && <span>{rev.source}</span>}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeFaqSection({ block }: { block: HomeSectionBlock }) {
  const faqs = (block.faqs ?? []).filter(
    (f) => f.question.trim().length > 0 && f.answer.trim().length > 0,
  );
  if (faqs.length === 0) return null;

  return (
    <div className={getSectionClasses(block, 'linen')}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            <h2 className="h2">{block.title.trim() || 'Frequently asked questions'}</h2>
            {block.subtitle.trim() && <p className="lead mt-2">{block.subtitle}</p>}
          </div>
        </div>

        <HomeFaqAccordion faqs={faqs} />
      </div>
    </div>
  );
}

export function HomeCtaBannerSection({ block }: { block: HomeSectionBlock }) {
  const title = block.title.trim();
  const subtitle = block.subtitle.trim();
  if (!title && !subtitle) return null;
  const toneClass =
    block.tone === 'LIGHT'
      ? 'tone-light'
      : block.tone === 'ACCENT'
        ? 'tone-accent'
        : 'tone-dark';
  const ctaLabel = block.ctaLabel.trim() || 'Explore menu';
  const padClass =
    block.spacing === 'COMPACT'
      ? 'cms-pad-compact'
      : block.spacing === 'SPACIOUS'
        ? 'cms-pad-spacious'
        : 'cms-pad-normal';

  return (
    <div className={`sec ${padClass}`}>
      <div className="wrap">
        <div className={`cms-cta-box ${toneClass}`}>
          <div className="max-w-[60ch]">
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            {title && (
              <h2 className="h2" style={{ marginTop: 8 }}>
                {title}
              </h2>
            )}
            {subtitle && <p className="lead mt-3">{subtitle}</p>}
          </div>
          <ActionButton
            href={block.ctaHref}
            label={ctaLabel}
            className={block.tone === 'LIGHT' ? 'btn' : 'btn light'}
          />
        </div>
      </div>
    </div>
  );
}

export function HomeLocationHoursSection({
  block,
  settings,
  openingHours,
}: {
  block: HomeSectionBlock;
  settings: PublicSettingsResponse;
  openingHours: OpeningHoursItem[];
}) {
  const sortedHours = [...openingHours].sort((a, b) => {
    const order = (d: number) => (d === 0 ? 7 : d);
    return order(a.weekday) - order(b.weekday);
  });

  return (
    <div className={getSectionClasses(block, 'linen')}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            <h2 className="h2">{block.title.trim() || 'Visit & Opening Hours'}</h2>
            {block.subtitle.trim() && <p className="lead mt-2">{block.subtitle}</p>}
          </div>
        </div>

        <div className="cms-loc-grid">
          <div className="cms-loc-card">
            <span className="eyebrow">Find us</span>
            <h3 className="h3">{settings.name}</h3>
            <p className="text-[15px] text-stone">
              {settings.addressLine1}
              {settings.cityPostcode ? `, ${settings.cityPostcode}` : ''}
              {settings.country ? `, ${settings.country}` : ''}
            </p>
            <div className="grid gap-1 text-[14px]">
              <div>
                Phone: <a href={`tel:${settings.phone}`} className="underline">{settings.phone}</a>
              </div>
              <div>
                Email: <a href={`mailto:${settings.email}`} className="underline">{settings.email}</a>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-2">
              <Link href="/contact" className="btn ghost sm">
                Directions &amp; Enquiry
              </Link>
              {settings.featureFlags.reservations && (
                <Link href="/reservations" className="btn sm">
                  Book a Table
                </Link>
              )}
            </div>
          </div>

          <div className="cms-loc-card">
            <span className="eyebrow">Opening hours</span>
            <div>
              {sortedHours.map((h) => (
                <div key={h.weekday} className="cms-hours-row">
                  <span className="font-medium">{WEEKDAY_NAMES[h.weekday] ?? 'Day'}</span>
                  <span className="num text-stone">
                    {h.isClosed ? 'Closed' : `${h.openTime} – ${h.closeTime}`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomeRichSplitSection({ block }: { block: HomeSectionBlock }) {
  const paragraphs = (block.body ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const bullets = (block.bullets ?? []).map((b) => b.trim()).filter(Boolean);
  const hasImage = Boolean(block.imageUrl && block.imageUrl.trim());
  const isDarkSurf = block.surface === 'DARK' || block.surface === 'ACCENT';

  return (
    <div className={getSectionClasses(block, 'canvas')}>
      <div className="wrap">
        <div className={`cms-split-grid${block.imagePosition === 'LEFT' ? ' is-img-left' : ''}`}>
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            {block.title.trim() && (
              <h2 className="h2" style={{ marginTop: 10 }}>
                {block.title}
              </h2>
            )}
            {block.subtitle.trim() && <p className="lead mt-3">{block.subtitle}</p>}
            {paragraphs.length > 0 && (
              <div className="cms-rich-body mt-4">
                {paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
            )}
            {bullets.length > 0 && (
              <ul className="cms-bullets">
                {bullets.map((b, idx) => (
                  <li key={idx}>{b}</li>
                ))}
              </ul>
            )}
            {(block.ctaLabel.trim() || block.secondaryCtaLabel.trim()) && (
              <div className="flex flex-wrap gap-3 mt-6">
                {block.ctaLabel.trim() && (
                  <ActionButton
                    href={block.ctaHref}
                    label={block.ctaLabel}
                    className={isDarkSurf ? 'btn light' : 'btn'}
                  />
                )}
                {block.secondaryCtaLabel.trim() && (
                  <ActionButton
                    href={block.secondaryCtaHref}
                    label={block.secondaryCtaLabel}
                    className="btn ghost"
                  />
                )}
              </div>
            )}
          </div>

          <figure className="cms-split-media">
            {hasImage ? (
              <img
                src={block.imageUrl!}
                alt={block.imageCaption.trim() || block.title || 'Featured photography'}
                loading="lazy"
              />
            ) : (
              <div
                className="flex items-center justify-center text-[13px] text-stone"
                style={{ aspectRatio: '4 / 3', background: 'var(--linen)' }}
              >
                Upload or pick a photo in Website Studio
              </div>
            )}
            {block.imageCaption.trim() && (
              <figcaption className="cms-split-cap">{block.imageCaption}</figcaption>
            )}
          </figure>
        </div>
      </div>
    </div>
  );
}

export function HomeImageBannerSection({ block }: { block: HomeSectionBlock }) {
  const hClass =
    block.imageHeight === 'SHORT'
      ? 'h-short'
      : block.imageHeight === 'TALL'
        ? 'h-tall'
        : 'h-medium';

  return (
    <div
      className={`cms-img-banner ${hClass}${block.align === 'CENTER' ? ' cms-align-center' : ''}`}
    >
      {block.imageUrl?.trim() && (
        <img
          src={block.imageUrl}
          alt={block.title || 'Banner photo'}
          className="cms-img-banner-bg"
          loading="lazy"
        />
      )}
      <div className="cms-img-banner-scrim" />
      <div className="wrap">
        <div style={block.align === 'CENTER' ? { maxWidth: '64ch', margin: '0 auto' } : { maxWidth: '60ch' }}>
          {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
          {block.title.trim() && (
            <h2 className="h2" style={{ marginTop: 10 }}>
              {block.title}
            </h2>
          )}
          {block.subtitle.trim() && <p className="lead mt-3">{block.subtitle}</p>}
          {(block.ctaLabel.trim() || block.secondaryCtaLabel.trim()) && (
            <div
              className="flex flex-wrap gap-3 mt-6"
              style={block.align === 'CENTER' ? { justifyContent: 'center' } : undefined}
            >
              {block.ctaLabel.trim() && (
                <ActionButton href={block.ctaHref} label={block.ctaLabel} className="btn light" />
              )}
              {block.secondaryCtaLabel.trim() && (
                <ActionButton
                  href={block.secondaryCtaHref}
                  label={block.secondaryCtaLabel}
                  className="btn light"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function HomeFeatureGridSection({ block }: { block: HomeSectionBlock }) {
  const cards = (block.cards ?? []).filter((c) => c.title.trim().length > 0);
  if (cards.length === 0) return null;
  const cols = block.columns === 2 || block.columns === 4 ? block.columns : 3;

  return (
    <div className={getSectionClasses(block, 'linen')}>
      <div className="wrap">
        <div className="sec-head">
          <div>
            {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
            {block.title.trim() && <h2 className="h2">{block.title}</h2>}
            {block.subtitle.trim() && <p className="lead mt-2">{block.subtitle}</p>}
          </div>
        </div>

        <div className={`cms-feat-grid cols-${cols}`}>
          {cards.map((card, idx) => (
            <article key={`${card.title}-${idx}`} className="cms-feat-card">
              {card.imageUrl?.trim() && (
                <div className="cms-feat-img">
                  <img src={card.imageUrl} alt={card.title} loading="lazy" />
                </div>
              )}
              <div className="cms-feat-body-wrap">
                {card.eyebrow.trim() && <span className="eyebrow">{card.eyebrow}</span>}
                <h3 className="h3">{card.title}</h3>
                {card.body.trim() && <p className="cms-feat-body">{card.body}</p>}
                {card.linkLabel.trim() && (
                  <ActionButton
                    href={card.linkHref}
                    label={`${card.linkLabel} →`}
                    className="cms-feat-link"
                  />
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

export function HomeRichTextSection({ block }: { block: HomeSectionBlock }) {
  const paragraphs = (block.body ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!block.title.trim() && paragraphs.length === 0) return null;
  const isDarkSurf = block.surface === 'DARK' || block.surface === 'ACCENT';

  return (
    <div className={getSectionClasses(block, 'canvas')}>
      <div className="wrap">
        <div className="cms-rich-text">
          {block.eyebrow.trim() && <span className="eyebrow">{block.eyebrow}</span>}
          {block.title.trim() && <h2 className="h2">{block.title}</h2>}
          {block.subtitle.trim() && <p className="lead">{block.subtitle}</p>}
          {paragraphs.length > 0 && (
            <div className="cms-rich-body">
              {paragraphs.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
          )}
          {block.ctaLabel.trim() && (
            <div className="pt-2">
              <ActionButton
                href={block.ctaHref}
                label={block.ctaLabel}
                className={isDarkSurf ? 'btn light' : 'btn'}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function CmsBlockView({
  block,
  settings,
  openingHours,
}: {
  block: HomeSectionBlock;
  settings: PublicSettingsResponse;
  openingHours: OpeningHoursItem[];
}) {
  switch (block.type) {
    case 'GALLERY':
      return <HomeGallerySection block={block} />;
    case 'TESTIMONIALS':
      return <HomeTestimonialsSection block={block} />;
    case 'FAQ':
      return <HomeFaqSection block={block} />;
    case 'CTA_BANNER':
      return <HomeCtaBannerSection block={block} />;
    case 'LOCATION_HOURS':
      return (
        <HomeLocationHoursSection
          block={block}
          settings={settings}
          openingHours={openingHours}
        />
      );
    case 'RICH_SPLIT':
      return <HomeRichSplitSection block={block} />;
    case 'IMAGE_BANNER':
      return <HomeImageBannerSection block={block} />;
    case 'FEATURE_GRID':
      return <HomeFeatureGridSection block={block} />;
    case 'RICH_TEXT':
      return <HomeRichTextSection block={block} />;
    default:
      return null;
  }
}
