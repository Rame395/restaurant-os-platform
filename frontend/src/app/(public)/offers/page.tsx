import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { OffersBrowser } from '@/components/OffersBrowser';
import { fetchServerPublicOffers } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_offers'),
    description: t('offers_sub'),
  };
}

export default async function OffersPage() {
  const [t, data] = await Promise.all([getTranslations(), fetchServerPublicOffers()]);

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
