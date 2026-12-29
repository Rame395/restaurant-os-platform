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

  const specials = menu.categories
    .flatMap((c) => c.items)
    .filter((i) => i.isSpecial || i.categoryKey === 'specials')
    .slice(0, 3);
  const topOffers = offersData.offers.slice(0, 3);

  const marqueeItems = [t('city_sh'), t('city_bk'), t('city_tk'), t('f_tag')];
  const marqueeRun = Array.from({ length: 8 }, () => marqueeItems).flat();

  return (
    <section className="page show">
      <div className="hero">
        <ArtworkFrame
          artKey="hero"
          label="Hero artwork"
          className="fill"
        />
        <div className="hero-scrim" />
        <HeroThreeEnhancement
          enabled={settings.featureFlags.threeHero}
          tokens={settings.themeTokens}
        />
        <div className="wrap" style={{ zIndex: 2 }}>
          <span className="eyebrow">{t('hero_eyebrow')}</span>
          <h1>{t('hero_title')}</h1>
          <p>{settings.tagline === 'A taste of Japan, Thailand and China' ? t('hero_sub') : settings.tagline}</p>
          <div className="hero-cta">
            <Link className="btn" href="/menu">
              {t('cta_order')}
            </Link>
            {flags.reservations && (
              <Link className="btn light" href="/reservations">
                {t('cta_book')}
              </Link>
            )}
          </div>
        </div>
      </div>

      <div className="cities">
        <div className="city">
          <i>01</i>
          <h3>{t('city_sh')}</h3>
          <p>{t('city_sh_t')}</p>
        </div>
        <div className="city">
          <i>02</i>
          <h3>{t('city_bk')}</h3>
          <p>{t('city_bk_t')}</p>
        </div>
        <div className="city">
          <i>03</i>
          <h3>{t('city_tk')}</h3>
          <p>{t('city_tk_t')}</p>
        </div>
      </div>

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

      <div className="sec">
        <div className="wrap">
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

          {menu.categories.length > 0 && (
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
                    className="tall hov"
                  />
                </div>
                <div className="a2">
                  <ArtworkFrame
                    artKey="story-home2"
                    label="Dish illustration"
                    className="sq hov"
                  />
                </div>
              </div>
              <HomeStoryAccordion />
            </div>

            <div className="statrow">
              <div>
                <b className="num">3</b>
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
              {t('cta_book')}
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
