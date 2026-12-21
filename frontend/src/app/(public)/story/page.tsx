import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ArtworkFrame } from '@/components/ArtworkFrame';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_story'),
    description: t('story_p1'),
  };
}

export default async function StoryPage() {
  const t = await getTranslations();

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('h_story')}</span>
          <h1>{t('story_title')}</h1>
        </div>
      </div>

      <div className="sec">
        <div className="wrap">
          <div className="story-body">
            <p>{t('story_p1')}</p>
            <p>{t('story_p2')}</p>
            <p>{t('story_p3')}</p>
          </div>
        </div>
      </div>

      <div className="sec alt">
        <div className="wrap">
          <h2 className="h2" style={{ marginBottom: 36 }}>
            {t('h_cities')}
          </h2>
          <div>
            <div className="cityrow">
              <ArtworkFrame artKey="city-shanghai" label="Shanghai · wok station" className="hov" />
              <div>
                <i>01</i>
                <h3>{t('city_sh')}</h3>
                <p className="tagl">{t('city_sh_t')}</p>
                <p>{t('sh_long')}</p>
              </div>
            </div>

            <div className="cityrow">
              <ArtworkFrame artKey="city-bangkok" label="Bangkok · curry and herbs" className="hov" />
              <div>
                <i>02</i>
                <h3>{t('city_bk')}</h3>
                <p className="tagl">{t('city_bk_t')}</p>
                <p>{t('bk_long')}</p>
              </div>
            </div>

            <div className="cityrow">
              <ArtworkFrame artKey="city-tokyo" label="Tokyo · broth and noodles" className="hov" />
              <div>
                <i>03</i>
                <h3>{t('city_tk')}</h3>
                <p className="tagl">{t('city_tk_t')}</p>
                <p>{t('tk_long')}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="sec">
        <div className="wrap">
          <span className="eyebrow">{t('phil_eyebrow')}</span>
          <h2 className="h2" style={{ margin: '10px 0 14px' }}>
            {t('h_phil')}
          </h2>
          <p className="lead">{t('phil_p')}</p>
          <div className="principles">
            <div>
              <h3 className="h3">{t('pr1_t')}</h3>
              <p>{t('pr1_p')}</p>
            </div>
            <div>
              <h3 className="h3">{t('pr2_t')}</h3>
              <p>{t('pr2_p')}</p>
            </div>
            <div>
              <h3 className="h3">{t('pr3_t')}</h3>
              <p>{t('pr3_p')}</p>
            </div>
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
