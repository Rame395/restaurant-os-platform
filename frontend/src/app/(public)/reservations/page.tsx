import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { FloorAvailabilityResponseSchema, type FloorAvailabilityResponse } from '@shabankyo/shared';
import { ReservationsClient } from '@/components/ReservationsClient';
import { apiFetch } from '@/lib/api-client';
import { getForwardedTenantHost } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_res'),
    description: t('res_sub'),
  };
}

export default async function ReservationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, sp, tenantHost] = await Promise.all([
    getTranslations(),
    searchParams,
    getForwardedTenantHost(),
  ]);

  const qDate = typeof sp.date === 'string' ? sp.date : undefined;
  const qTime = typeof sp.time === 'string' ? sp.time : undefined;
  const qParty = typeof sp.party === 'string' ? Number(sp.party) : 2;
  const qNotes = typeof sp.notes === 'string' ? sp.notes : '';

  const qs = new URLSearchParams();
  if (qDate) qs.set('date', qDate);
  if (qTime) qs.set('time', qTime);

  let initialAvailability: FloorAvailabilityResponse;
  try {
    initialAvailability = await apiFetch(
      `/api/v1/reservations/availability${qs.toString() ? `?${qs.toString()}` : ''}`,
      { schema: FloorAvailabilityResponseSchema, tenantHost },
    );
  } catch {
    initialAvailability = {
      date: new Date().toISOString().slice(0, 10),
      time: '19:00',
      slots: ['19:00'],
      isClosed: false,
      closedReason: null,
      bookingMinutes: 120,
      maxPartySize: 6,
      allowGuestTablePick: true,
      floor360Enabled: true,
      floors: [],
      zones: [],
      combinations: [],
      upcomingBookings: [],
    };
  }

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
        <div className="wrap">
          <ReservationsClient
            initialAvailability={initialAvailability}
            initialParty={Number.isFinite(qParty) && qParty > 0 ? qParty : 2}
            initialNotes={qNotes}
          />
        </div>
      </div>
    </section>
  );
}
