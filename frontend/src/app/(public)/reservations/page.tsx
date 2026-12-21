import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { fetchServerPublicMenu, fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_res'),
    description: t('res_sub'),
  };
}

export default async function ReservationsBridgePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, sp, settings, menu] = await Promise.all([
    getTranslations(),
    searchParams,
    fetchServerPublicSettings(),
    fetchServerPublicMenu(),
  ]);

  const notes = typeof sp.notes === 'string' ? sp.notes : null;
  const date = typeof sp.date === 'string' ? sp.date : null;
  const time = typeof sp.time === 'string' ? sp.time : null;
  const party = typeof sp.party === 'string' ? sp.party : null;

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('cta_book')}</span>
          <h1>{t('h_res')}</h1>
          <p className="lead">{t('res_sub')}</p>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap max-w-[760px]">
          <div className="panel grid gap-4">
            <p className="eyebrow">
              {t('tables_free', {
                n: menu.stats.availableTablesTonight,
                total: menu.stats.tableCount,
                t: '19:00',
              })}
            </p>
            <h2 className="h3">{settings.name}</h2>
            <p className="lead">{t('res_phase3_note')}</p>
            {(notes || date || time || party) && (
              <div className="p-4 bg-canvas border border-line rounded-[4px] text-[14px]">
                {notes && (
                  <p>
                    <b>Event / Notes:</b> {notes}
                  </p>
                )}
                {date && (
                  <p>
                    <b>{t('date')}:</b> {date} {time ? `· ${time}` : ''}
                  </p>
                )}
                {party && (
                  <p>
                    <b>{t('party')}:</b> {party}
                  </p>
                )}
              </div>
            )}
            <div className="flex flex-wrap gap-3 mt-2">
              <Link href="/contact" className="btn">
                {t('nav_contact')}
              </Link>
              <Link href="/menu" className="btn ghost">
                {t('cta_order')}
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
