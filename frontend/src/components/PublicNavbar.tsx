'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useBasket } from './BasketProvider';
import { BrandLogo } from './BrandLogo';
import { Icon } from './Icon';

const LANGS: Array<[string, string]> = [
  ['en', 'EN'],
  ['ja', '日本語'],
  ['zh', '中文'],
  ['th', 'ไทย'],
];

export function PublicNavbar() {
  const t = useTranslations();
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { settings, itemCount, openBasket } = useBasket();
  const [mobileOpen, setMobileOpen] = useState(false);

  const switchLang = (nextLocale: string) => {
    document.cookie = `NEXT_LOCALE=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
    setMobileOpen(false);
    router.refresh();
  };

  const flags = settings.featureFlags;
  const navItems: Array<[string, string]> = [
    ...(flags.publicSite ? ([['/', t('nav_home')]] as Array<[string, string]>) : []),
    ['/menu', t('nav_menu')],
    ...(flags.offers ? ([['/offers', t('nav_offers')]] as Array<[string, string]>) : []),
    ...(flags.reservations ? ([['/reservations', t('nav_res')]] as Array<[string, string]>) : []),
    ...(flags.story ? ([['/story', t('nav_story')]] as Array<[string, string]>) : []),
    ['/contact', t('nav_contact')],
  ];

  const site = settings.siteConfig;
  const ann = site?.announcement;
  const isDarkNav = site?.headerStyle === 'DARK';
  const showAnnouncement = Boolean(ann?.enabled && ann.text.trim());
  const safeHrefOrDefault = (raw: string | undefined, fallback = '/menu') =>
    raw &&
    ((raw.startsWith('/') && !raw.startsWith('//')) || /^https?:\/\//i.test(raw))
      ? raw
      : fallback;
  const safeAnnHref = safeHrefOrDefault(ann?.linkHref, '/menu');

  const customPageNav = (site?.customPages ?? [])
    .filter((p) => p.published && p.showInNav)
    .map((p) => ({
      href: `/p/${p.slug}`,
      label: p.navLabel.trim() || p.title,
      newTab: false,
    }));

  const customLinksNav = (site?.customNavLinks ?? [])
    .filter((l) => l.label.trim() && l.href.trim())
    .map((l) => ({
      href: safeHrefOrDefault(l.href, '/'),
      label: l.label.trim(),
      newTab: l.newTab,
    }));

  const fullNavItems = [
    ...navItems.map(([href, label]) => ({ href, label, newTab: false })),
    ...customPageNav,
    ...customLinksNav,
  ];

  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <>
      {showAnnouncement && ann && (
        <div
          className={`ann-bar ${
            ann.tone === 'DARK'
              ? 'tone-dark'
              : ann.tone === 'LIGHT'
                ? 'tone-light'
                : 'tone-accent'
          }`}
          role="region"
          aria-label="Announcement"
        >
          <div className="wrap ann-bar-inner">
            <span>{ann.text}</span>
            {ann.linkLabel.trim() && (
              <Link href={safeAnnHref} className="ann-bar-link">
                {ann.linkLabel} →
              </Link>
            )}
          </div>
        </div>
      )}
      <header className={`nav${isDarkNav ? ' nav-dark' : ''}`}>
        <div className="wrap">
          <Link className="brand" href="/" aria-label={`${settings.name} home`}>
            <BrandLogo
              className="w-10 h-10"
              inverted={isDarkNav}
              logoUrl={site?.logoUrl}
              alt={settings.name}
            />
            <span>
              <b className="uppercase">{settings.name}</b>
              <small className="uppercase">{settings.tagline}</small>
            </span>
          </Link>

          <nav className="nav-links" aria-label="Main">
            {fullNavItems.map((item, idx) =>
              item.newTab || /^https?:\/\//i.test(item.href) ? (
                <a
                  key={`${item.href}-${idx}`}
                  href={item.href}
                  target={item.newTab ? '_blank' : undefined}
                  rel={item.newTab ? 'noreferrer' : undefined}
                >
                  {item.label}
                </a>
              ) : (
                <Link
                  key={`${item.href}-${idx}`}
                  href={item.href}
                  className={isActive(item.href) ? 'active' : ''}
                >
                  {item.label}
                </Link>
              ),
            )}
          </nav>

          <div className="nav-right">
            <div className="lang" role="group" aria-label="Language">
              {LANGS.map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  className={locale === code ? 'active' : ''}
                  onClick={() => switchLang(code)}
                >
                  {label}
                </button>
              ))}
            </div>
            <Link className="staff-link" href="/staff/login">
              {t('staff')}
            </Link>
            {flags.onlineOrdering && (
              <button
                type="button"
                className="icon-btn"
                onClick={openBasket}
                aria-label={t('h_basket')}
              >
                <Icon name="bag" />
                {itemCount > 0 && <span className="bcount">{itemCount}</span>}
              </button>
            )}
            <button
              type="button"
              className="icon-btn burger"
              onClick={() => setMobileOpen((o) => !o)}
              aria-label="Menu"
              aria-expanded={mobileOpen}
            >
              <Icon name="menu" />
            </button>
          </div>
        </div>
      </header>

      {mobileOpen && (
        <div
          className="mnav-bg"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}
      <div className={`mnav ${mobileOpen ? 'open' : ''}`}>
        <div className="mnav-cta">
          <Link className="btn sm" href="/menu" onClick={() => setMobileOpen(false)}>
            {t('cta_order')}
          </Link>
          {flags.reservations && (
            <Link className="btn sm ghost" href="/reservations" onClick={() => setMobileOpen(false)}>
              {t('cta_book')}
            </Link>
          )}
        </div>
        {fullNavItems.map((item, idx) =>
          item.newTab || /^https?:\/\//i.test(item.href) ? (
            <a
              key={`${item.href}-${idx}`}
              className="m"
              href={item.href}
              target={item.newTab ? '_blank' : undefined}
              rel={item.newTab ? 'noreferrer' : undefined}
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </a>
          ) : (
            <Link
              key={`${item.href}-${idx}`}
              className={`m ${isActive(item.href) ? 'active' : ''}`}
              href={item.href}
              onClick={() => setMobileOpen(false)}
            >
              {item.label}
            </Link>
          ),
        )}
        <div className="lang" role="group" aria-label="Language">
          {LANGS.map(([code, label]) => (
            <button
              key={code}
              type="button"
              className={locale === code ? 'active' : ''}
              onClick={() => switchLang(code)}
            >
              {label}
            </button>
          ))}
        </div>
        <Link className="staff-link" href="/staff/login" onClick={() => setMobileOpen(false)}>
          {t('staff')}
        </Link>
      </div>
    </>
  );
}
