import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import type { PublicSettingsResponse } from '@shabankyo/shared';
import { LOCALE_TO_INTL, type AppLocale } from '@/i18n/locales';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icon';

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

export async function PublicFooter({ settings }: { settings: PublicSettingsResponse }) {
  const t = await getTranslations();
  const locale = (await getLocale()) as AppLocale;
  const intlLocale = LOCALE_TO_INTL[locale] ?? 'en-GB';
  const todayDow = getTodayWeekdayInTimezone(settings.timezone);

  const orderedDays = [1, 2, 3, 4, 5, 6, 0];
  const hoursByDay = new Map(settings.openingHours.map((h) => [h.weekday, h]));

  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <Link className="brand" href="/">
              <BrandLogo
                className="w-10 h-10"
                inverted
                logoUrl={settings.siteConfig?.logoUrl}
                alt={settings.name}
              />
              <span>
                <b className="uppercase">{settings.name}</b>
                <small className="uppercase">{settings.tagline}</small>
              </span>
            </Link>
            <p style={{ marginTop: 18, maxWidth: '30ch' }}>
              {settings.siteConfig?.footerBlurb?.trim() ||
                (settings.tagline === 'A taste of Japan, Thailand and China'
                  ? t('hero_sub')
                  : settings.tagline)}
            </p>
          </div>

          <div>
            <h4>{t('f_visit')}</h4>
            <ul>
              <li>{settings.addressLine1}</li>
              <li>{settings.cityPostcode}</li>
              <li>
                <a href={`tel:${settings.phone.replace(/\s+/g, '')}`}>{settings.phone}</a>
              </li>
              <li>
                <a href={`mailto:${settings.email}`}>{settings.email}</a>
              </li>
            </ul>
          </div>

          <div>
            <h4>{t('f_hours')}</h4>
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
          </div>

          <div>
            <h4>{t('f_follow')}</h4>
            <div className="social">
              <a href={settings.socialLinks.instagram || '/'} aria-label="Instagram">
                <Icon name="ig" />
              </a>
              <a href={settings.socialLinks.facebook || '/'} aria-label="Facebook">
                <Icon name="fb" />
              </a>
              <a href={settings.socialLinks.tiktok || '/'} aria-label="TikTok">
                <Icon name="tt" />
              </a>
            </div>
            <p style={{ marginTop: 22 }}>
              <Link
                className="staff-link"
                href="/staff/login"
                style={{ color: '#8B857C', borderColor: '#4A4642' }}
              >
                {t('staff')}
              </Link>
              {' · '}
              <Link
                className="staff-link"
                href="/privacy"
                style={{ color: '#8B857C', borderColor: '#4A4642' }}
              >
                {t('privacy_link')}
              </Link>
            </p>
            {(() => {
              const pageLinks = (settings.siteConfig?.customPages ?? [])
                .filter((p) => p.published && p.showInFooter)
                .map((p) => ({
                  label: p.navLabel.trim() || p.title,
                  href: `/p/${p.slug}`,
                  newTab: false,
                }));
              const extraLinks = (settings.siteConfig?.customFooterLinks ?? [])
                .filter((l) => l.label.trim() && l.href.trim())
                .map((l) => ({
                  label: l.label.trim(),
                  href:
                    l.href.startsWith('/') && !l.href.startsWith('//')
                      ? l.href
                      : /^https?:\/\//i.test(l.href)
                        ? l.href
                        : '/',
                  newTab: l.newTab,
                }));
              const allFooterLinks = [...pageLinks, ...extraLinks];
              if (allFooterLinks.length === 0) return null;
              return (
                <div className="flex flex-wrap gap-x-3 gap-y-1.5 mt-4 text-[13px]">
                  {allFooterLinks.map((lnk, idx) =>
                    lnk.newTab || /^https?:\/\//i.test(lnk.href) ? (
                      <a
                        key={`${lnk.href}-${idx}`}
                        href={lnk.href}
                        target={lnk.newTab ? '_blank' : undefined}
                        rel={lnk.newTab ? 'noreferrer' : undefined}
                        className="underline underline-offset-4 hover:text-white"
                      >
                        {lnk.label}
                      </a>
                    ) : (
                      <Link
                        key={`${lnk.href}-${idx}`}
                        href={lnk.href}
                        className="underline underline-offset-4 hover:text-white"
                      >
                        {lnk.label}
                      </Link>
                    ),
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        <div className="foot-base">
          <span>
            © {new Date().getFullYear()} {settings.name.toUpperCase()}
          </span>
          <span>
            {settings.name.toUpperCase()} / {t('f_tag')}
          </span>
        </div>
      </div>
    </footer>
  );
}
