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
  const safeAnnHref =
    ann?.linkHref &&
    ((ann.linkHref.startsWith('/') && !ann.linkHref.startsWith('//')) ||
      /^https?:\/\//i.test(ann.linkHref))
      ? ann.linkHref
      : '/menu';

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
            {navItems.map(([href, label]) => (
              <Link key={href} href={href} className={isActive(href) ? 'active' : ''}>
                {label}
              </Link>
            ))}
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
        {navItems.map(([href, label]) => (
          <Link
            key={href}
            className={`m ${isActive(href) ? 'active' : ''}`}
            href={href}
            onClick={() => setMobileOpen(false)}
          >
            {label}
          </Link>
        ))}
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
