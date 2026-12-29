import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { OffersBrowser } from '@/components/OffersBrowser';
import { fetchServerPublicOffers, fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_offers'),
    description: t('offers_sub'),
  };
}

export default async function OffersPage() {
  const [t, settings, data] = await Promise.all([
    getTranslations(),
    fetchServerPublicSettings(),
    fetchServerPublicOffers(),
  ]);

  if (!settings.featureFlags.offers) {
    return (
      <section className="page show">
        <div className="phead">
          <div className="wrap">
            <span className="eyebrow">{settings.name}</span>
            <h1>{t('h_offers')}</h1>
            <p className="lead">Offers &amp; events are currently unavailable for {settings.name}.</p>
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

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('offers_sub')}</span>
          <h1>{t('h_offers')}</h1>
        </div>
      </div>
      <OffersBrowser offers={data.offers} />
    </section>
  );
}
