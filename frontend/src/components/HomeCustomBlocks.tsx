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

export function HomeGallerySection({ block }: { block: HomeSectionBlock }) {
  const photos = (block.photos ?? []).filter((p) => p.imageUrl.trim().length > 0);
  if (photos.length === 0) return null;
  const cols = block.columns === 2 || block.columns === 4 ? block.columns : 3;

  return (
    <div className="sec alt">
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
    <div className="sec">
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
    <div className="sec alt">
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
  const href = safeBlockHref(block.ctaHref, '/menu');
  const ctaLabel = block.ctaLabel.trim() || 'Explore menu';
  const isExternal = /^https?:\/\//i.test(href);

  return (
    <div className="sec">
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
          {isExternal ? (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className={block.tone === 'LIGHT' ? 'btn' : 'btn light'}
            >
              {ctaLabel}
            </a>
          ) : (
            <Link href={href} className={block.tone === 'LIGHT' ? 'btn' : 'btn light'}>
              {ctaLabel}
            </Link>
          )}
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
    <div className="sec alt">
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
            <div className="grid gap-1 text-[14px] text-ink">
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
                  <span className="font-medium text-ink">{WEEKDAY_NAMES[h.weekday] ?? 'Day'}</span>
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
