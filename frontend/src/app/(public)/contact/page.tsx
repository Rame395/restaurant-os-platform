import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { ContactEnquiryForm } from '@/components/ContactEnquiryForm';
import { Icon } from '@/components/Icon';
import { LOCALE_TO_INTL, type AppLocale } from '@/i18n/locales';
import { fetchServerPublicSettings } from '@/lib/tenant-server';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations();
  return {
    title: t('h_contact'),
    description: t('h_enquiry'),
  };
}

function getTodayWeekdayInTimezone(timezone: string): number {
  const short = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    weekday: 'short',
  }).format(new Date());
  const map: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return map[short] ?? new Date().getDay();
}

export default async function ContactPage() {
  const [t, locale, settings] = await Promise.all([
    getTranslations(),
    getLocale(),
    fetchServerPublicSettings(),
  ]);
  const intlLocale = LOCALE_TO_INTL[(locale as AppLocale) || 'en'] ?? 'en-GB';
  const todayDow = getTodayWeekdayInTimezone(settings.timezone);
  const orderedDays = [1, 2, 3, 4, 5, 6, 0];
  const hoursByDay = new Map(settings.openingHours.map((h) => [h.weekday, h]));

  return (
    <section className="page show">
      <div className="phead">
        <div className="wrap">
          <span className="eyebrow">{t('nav_contact')}</span>
          <h1>{t('h_contact')}</h1>
        </div>
      </div>

      <div className="sec" style={{ paddingTop: 40 }}>
        <div className="wrap contact-grid">
          <div>
            <div className="info">
              <div>
                <Icon name="pin" />
                <div>
                  <small>{t('addr')}</small>
                  {settings.addressLine1}
                  <br />
                  {settings.cityPostcode}
                  <br />
                  {settings.country}
                </div>
              </div>
              <div>
                <Icon name="phone" />
                <div>
                  <small>{t('call')}</small>
                  <a href={`tel:${settings.phone.replace(/\s+/g, '')}`}>{settings.phone}</a>
                </div>
              </div>
              <div>
                <Icon name="mail" />
                <div>
                  <small>{t('email')}</small>
                  <a href={`mailto:${settings.email}`}>{settings.email}</a>
                </div>
              </div>
            </div>

            <h2 className="h3" style={{ margin: '32px 0 10px' }}>
              {t('f_hours')}
            </h2>
            <table className="hours">
              <tbody>
                {orderedDays.map((d) => {
                  const row = hoursByDay.get(d);
                  const dayName = new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(
                    intlLocale,
                    { weekday: 'long', timeZone: 'UTC' },
                  );
                  return (
                    <tr key={d} className={d === todayDow ? 'today' : ''}>
                      <td>{dayName}</td>
                      <td>
                        {row
                          ? row.isClosed
                            ? t('closed')
                            : `${row.openTime} – ${row.closeTime}`
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="map" aria-label="Map placeholder">
              <svg
                className="grid"
                viewBox="0 0 400 250"
                preserveAspectRatio="xMidYMid slice"
                fill="none"
                stroke="#DDD6C9"
                strokeWidth="1.5"
              >
                <path d="M-10 70h420M-10 150h420M-10 215h420M70-10v270M165-10v270M250-10v270M335-10v270" />
                <path d="M-10 20 420 240" stroke="#FFFFFF" strokeWidth="10" />
                <path d="M-10 20 420 240" />
              </svg>
              <div className="pinlbl">
                <Icon name="pin" />
                {settings.name.toUpperCase()}
              </div>
            </div>
          </div>

          <ContactEnquiryForm />
        </div>
      </div>
    </section>
  );
}
