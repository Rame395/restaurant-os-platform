import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { MenuBrowser } from '@/components/MenuBrowser';
import { fetchServerPublicMenu } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_menu'),
    description: t('menu_sub'),
  };
}

export default async function MenuPage() {
  const [t, menu] = await Promise.all([getTranslations(), fetchServerPublicMenu()]);

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('f_tag')}</span>
          <h1>{t('h_menu')}</h1>
          <p className="lead">{t('menu_sub')}</p>
        </div>
      </div>
      <MenuBrowser categories={menu.categories} />
    </section>
  );
}
