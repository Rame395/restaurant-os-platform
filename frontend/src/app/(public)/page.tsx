import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { ArtworkFrame } from '@/components/ArtworkFrame';
import { HeroThreeEnhancement } from '@/components/HeroThreeEnhancement';
import { HomeSpecials } from '@/components/HomeSpecials';
import { HomeStoryAccordion } from '@/components/HomeStoryAccordion';
import { Icon } from '@/components/Icon';
import { OfferCard } from '@/components/OfferCard';
import {
  fetchServerPublicMenu,
  fetchServerPublicOffers,
  fetchServerPublicSettings,
} from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [t, locale, settings, menu, offersData] = await Promise.all([
    getTranslations(),
    getLocale(),
    fetchServerPublicSettings(),
    fetchServerPublicMenu(),
    fetchServerPublicOffers(),
  ]);

  if (!settings.featureFlags.publicSite) {
    redirect('/menu');
  }

  const flags = settings.featureFlags;
  const site = settings.siteConfig;
  const layoutMode = site?.layoutMode ?? 'EDITORIAL';

  const heroEyebrow = site?.heroEyebrow?.trim() || t('hero_eyebrow');
  const heroTitle = site?.heroTitle?.trim() || t('hero_title');
  const heroSubtitle =
    site?.heroSubtitle?.trim() ||
    (settings.tagline === 'A taste of Japan, Thailand and China' ? t('hero_sub') : settings.tagline);
  const primaryCtaLabel = site?.primaryCtaLabel?.trim() || t('cta_order');
  const secondaryCtaLabel = site?.secondaryCtaLabel?.trim() || t('cta_book');

  const specials = menu.categories
    .flatMap((c) => c.items)
    .filter((i) => i.isSpecial || i.categoryKey === 'specials')
    .slice(0, 3);
  const topOffers = offersData.offers.slice(0, 3);

  const customHighlights = (site?.highlights ?? []).filter((h) => h.title.trim());
  const highlightCards =
    customHighlights.length > 0
      ? customHighlights.map((h, idx) => ({
          eyebrow: h.eyebrow?.trim() || String(idx + 1).padStart(2, '0'),
          title: h.title,
          subtitle: h.subtitle,
        }))
      : [
          { eyebrow: '01', title: t('city_sh'), subtitle: t('city_sh_t') },
          { eyebrow: '02', title: t('city_bk'), subtitle: t('city_bk_t') },
          { eyebrow: '03', title: t('city_tk'), subtitle: t('city_tk_t') },
        ];

  const customMarquee = (site?.marqueeItems ?? []).map((m) => m.trim()).filter(Boolean);
  const marqueeItems =
    customMarquee.length > 0
      ? customMarquee
      : customHighlights.length > 0
        ? [...customHighlights.map((h) => h.title), settings.tagline]
        : [t('city_sh'), t('city_bk'), t('city_tk'), t('f_tag')];
  const marqueeRun = Array.from({ length: 8 }, () => marqueeItems).flat();

  const highlightCountClass =
    highlightCards.length === 1
      ? 'cols-1'
      : highlightCards.length === 2
        ? 'cols-2'
        : highlightCards.length === 4
          ? 'cols-4'
          : '';

  const specialsSection =
    (site?.showSpecials ?? true) || (site?.showCategoriesStrip ?? true) ? (
      <div className="sec">
        <div className="wrap">
          {(site?.showSpecials ?? true) && (
            <>
              <div className="sec-head">
                <div>
                  <span className="eyebrow">{t('specials_sub')}</span>
                  <h2 className="h2">{t('h_specials')}</h2>
                </div>
                <Link className="link" href="/menu">
                  <span>{t('view_menu')}</span>
                  <Icon name="arrow" />
                </Link>
              </div>
              <HomeSpecials specials={specials} />
            </>
          )}

          {(site?.showCategoriesStrip ?? true) && menu.categories.length > 0 && (
            <div className="home-cats" aria-label="Browse menu sections">
              {menu.categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`/menu?cat=${encodeURIComponent(cat.key)}`}
                  className="home-cat-pill"
                >
                  <span>{cat.translations[locale] || cat.name}</span>
                  <em className="num">{cat.items.length}</em>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    ) : null;

  const highlightsSection =
    (site?.showHighlights ?? true) && highlightCards.length > 0 ? (
      <div className={`cities ${highlightCountClass}`.trim()}>
        {highlightCards.map((card, idx) => (
          <div className="city" key={`${card.title}-${idx}`}>
            <i>{card.eyebrow}</i>
            <h3>{card.title}</h3>
            {card.subtitle && <p>{card.subtitle}</p>}
          </div>
        ))}
      </div>
    ) : null;

  const marqueeSection = (site?.showMarquee ?? true) ? (
    <div className="marquee" aria-hidden="true">
      <div className="mq">
        {marqueeRun.map((label, idx) => (
          <span key={idx} className="inline-flex items-center gap-[34px]">
            <span>{label}</span>
            <i />
          </span>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <section className="page show">
      {layoutMode === 'SPLIT_HERO' ? (
        <div className="hero-split">
          <div className="wrap hero-split-grid">
            <div>
              <span className="eyebrow">{heroEyebrow}</span>
              <h1>{heroTitle}</h1>
              <p className="lead">{heroSubtitle}</p>
              <div className="hero-cta">
                <Link className="btn" href="/menu">
                  {primaryCtaLabel}
                </Link>
                {flags.reservations && (
                  <Link className="btn ghost" href="/reservations">
                    {secondaryCtaLabel}
                  </Link>
                )}
              </div>
            </div>
            <div className="hero-split-media">
              <ArtworkFrame
                artKey="hero"
                label={heroTitle}
                imageUrl={site?.heroImageUrl}
                photoStyle="cover"
                className="hov"
              />
            </div>
          </div>
        </div>
      ) : layoutMode === 'EXPRESS_MENU' ? (
        <div className="hero-express">
          <div className="wrap">
            <span className="eyebrow">{heroEyebrow}</span>
            <div className="hero-express-row">
              <div>
                <h1>{heroTitle}</h1>
                <p>{heroSubtitle}</p>
              </div>
              <div className="hero-cta" style={{ marginTop: 0 }}>
                <Link className="btn" href="/menu">
                  {primaryCtaLabel}
                </Link>
                {flags.reservations && (
                  <Link className="btn light" href="/reservations">
                    {secondaryCtaLabel}
                  </Link>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="hero">
          <ArtworkFrame
            artKey="hero"
            label="Hero artwork"
            imageUrl={site?.heroImageUrl}
            photoStyle="cover"
            className="fill"
          />
          <div className="hero-scrim" />
          <HeroThreeEnhancement
            enabled={settings.featureFlags.threeHero}
            tokens={settings.themeTokens}
          />
          <div className="wrap" style={{ zIndex: 2 }}>
            <span className="eyebrow">{heroEyebrow}</span>
            <h1>{heroTitle}</h1>
            <p>{heroSubtitle}</p>
            <div className="hero-cta">
              <Link className="btn" href="/menu">
                {primaryCtaLabel}
              </Link>
              {flags.reservations && (
                <Link className="btn light" href="/reservations">
                  {secondaryCtaLabel}
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {layoutMode === 'EXPRESS_MENU' ? (
        <>
          {specialsSection}
          {highlightsSection}
          {marqueeSection}
        </>
      ) : (
        <>
          {highlightsSection}
          {marqueeSection}
          {specialsSection}
        </>
      )}

      {flags.offers && (
        <div className="sec alt">
          <div className="wrap">
            <div className="sec-head">
              <div>
                <span className="eyebrow">{t('offers_sub')}</span>
                <h2 className="h2">{t('h_offers')}</h2>
              </div>
              <Link className="link" href="/offers">
                <span>{t('see_offers')}</span>
                <Icon name="arrow" />
              </Link>
            </div>
            <div className="cards3">
              {topOffers.map((offer) => (
                <OfferCard key={offer.id} offer={offer} />
              ))}
            </div>
          </div>
        </div>
      )}

      {flags.story && (
        <div className="sec story-home">
          <div className="wrap">
            <div className="split">
              <div className="story-art">
                <div>
                  <ArtworkFrame
                    artKey="story-home"
                    label="Kitchen illustration"
                    imageUrl={site?.storyImage1Url}
                    photoStyle="cover"
                    className="tall hov"
                  />
                </div>
                <div className="a2">
                  <ArtworkFrame
                    artKey="story-home2"
                    label="Dish illustration"
                    imageUrl={site?.storyImage2Url}
                    photoStyle="cover"
                    className="sq hov"
                  />
                </div>
              </div>
              <HomeStoryAccordion site={site} />
            </div>

            {(site?.showStatsRow ?? true) && (
              <div className="statrow">
                <div>
                  <b className="num">{customHighlights.length > 0 ? customHighlights.length : 3}</b>
                  <span>{t('stat_cities')}</span>
                </div>
                <div>
                  <b className="num">{menu.stats.dishCount}</b>
                  <span>{t('stat_dishes')}</span>
                </div>
                <div>
                  <b className="num">{menu.stats.tableCount}</b>
                  <span>{t('stat_tables')}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {flags.reservations && (
        <div className="callout">
          <div className="wrap">
            <div>
              <h2 className="h2">{t('h_book')}</h2>
              <p>{t('book_sub')}</p>
              <span className="avail">
                <i className="dot" style={{ background: '#fff' }} />
                {t('tables_free', {
                  n: menu.stats.availableTablesTonight,
                  total: menu.stats.tableCount,
                  t: '19:00',
                })}
              </span>
            </div>
            <Link className="btn light" href="/reservations">
              {secondaryCtaLabel}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
