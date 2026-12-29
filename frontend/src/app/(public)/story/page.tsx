import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { ArtworkFrame } from '@/components/ArtworkFrame';
import { fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const [t, settings] = await Promise.all([getTranslations(), fetchServerPublicSettings()]);
  const site = settings.siteConfig;
  const title = site?.storyTitle?.trim() || t('h_story');
  const description = site?.storyParagraphs?.[0]?.trim() || t('story_p1');
  return {
    title,
    description,
  };
}

export default async function StoryPage() {
  const [t, settings] = await Promise.all([getTranslations(), fetchServerPublicSettings()]);

  if (!settings.featureFlags.story) {
    return (
      <section className="page show">
        <div className="phead">
          <div className="wrap">
            <span className="eyebrow">{settings.name}</span>
            <h1>{t('h_story')}</h1>
            <p className="lead">Our story page is disabled for {settings.name}.</p>
            <div className="mt-6">
              <Link className="btn" href="/menu">
                {t('view_menu')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const site = settings.siteConfig;
  const eyebrow = site?.storyEyebrow?.trim() || t('h_story');
  const title = site?.storyTitle?.trim() || t('story_title');
  const customParagraphs = (site?.storyParagraphs ?? []).map((p) => p.trim()).filter(Boolean);
  const paragraphs =
    customParagraphs.length > 0 ? customParagraphs : [t('story_p1'), t('story_p2'), t('story_p3')];

  const customHighlights = (site?.highlights ?? []).filter((h) => h.title.trim());
  const defaultCityKeys = ['city-shanghai', 'city-bangkok', 'city-tokyo'] as const;
  const cityRows =
    customHighlights.length > 0
      ? customHighlights.map((h, idx) => ({
          num: h.eyebrow?.trim() || String(idx + 1).padStart(2, '0'),
          title: h.title,
          tag: h.subtitle,
          body: h.description || h.subtitle,
          artKey: defaultCityKeys[idx % defaultCityKeys.length] ?? 'city-shanghai',
          imageUrl: h.imageUrl ?? null,
        }))
      : [
          {
            num: '01',
            title: t('city_sh'),
            tag: t('city_sh_t'),
            body: t('sh_long'),
            artKey: 'city-shanghai',
            imageUrl: null as string | null,
          },
          {
            num: '02',
            title: t('city_bk'),
            tag: t('city_bk_t'),
            body: t('bk_long'),
            artKey: 'city-bangkok',
            imageUrl: null as string | null,
          },
          {
            num: '03',
            title: t('city_tk'),
            tag: t('city_tk_t'),
            body: t('tk_long'),
            artKey: 'city-tokyo',
            imageUrl: null as string | null,
          },
        ];

  const customPrinciples = (site?.principles ?? []).filter((p) => p.title.trim());
  const principles =
    customPrinciples.length > 0
      ? customPrinciples
      : [
          { title: t('pr1_t'), body: t('pr1_p') },
          { title: t('pr2_t'), body: t('pr2_p') },
          { title: t('pr3_t'), body: t('pr3_p') },
        ];

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="sec">
        <div className="wrap">
          <div className="story-body">
            {paragraphs.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>
        </div>
      </div>

      <div className="sec alt">
        <div className="wrap">
          <h2 className="h2" style={{ marginBottom: 36 }}>
            {customHighlights.length > 0 ? 'Kitchen Highlights' : t('h_cities')}
          </h2>
          <div>
            {cityRows.map((row, idx) => (
              <div className="cityrow" key={`${row.title}-${idx}`}>
                <ArtworkFrame
                  artKey={row.artKey}
                  label={row.title}
                  imageUrl={row.imageUrl}
                  photoStyle="cover"
                  className="hov"
                />
                <div>
                  <i>{row.num}</i>
                  <h3>{row.title}</h3>
                  {row.tag && <p className="tagl">{row.tag}</p>}
                  {row.body && <p>{row.body}</p>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="sec">
        <div className="wrap">
          <span className="eyebrow">{t('phil_eyebrow')}</span>
          <h2 className="h2" style={{ margin: '10px 0 14px' }}>
            {site?.principlesTitle?.trim() || t('h_phil')}
          </h2>
          <p className="lead">{site?.principlesLead?.trim() || t('phil_p')}</p>
          <div className="principles">
            {principles.map((p, idx) => (
              <div key={`${p.title}-${idx}`}>
                <h3 className="h3">{p.title}</h3>
                <p>{p.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="sec alt">
        <div className="wrap">
          <h2 className="h2" style={{ marginBottom: 28 }}>
            {t('h_gallery')}
          </h2>
          <div className="gallery">
            <ArtworkFrame artKey="g1" label="Gallery 01" className="hov" />
            <ArtworkFrame artKey="g2" label="Gallery 02" className="hov" />
            <ArtworkFrame artKey="g3" label="Gallery 03" className="hov" />
            <ArtworkFrame artKey="g4" label="Gallery 04" className="hov" />
            <ArtworkFrame artKey="g5" label="Gallery 05" className="hov" />
            <ArtworkFrame artKey="g6" label="Gallery 06" className="hov" />
          </div>
        </div>
      </div>
    </section>
  );
}
