'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { OfferPublic } from '@shabankyo/shared';
import { LOCALE_TO_INTL, type AppLocale } from '@/i18n/locales';
import { useBasket } from './BasketProvider';
import { Icon } from './Icon';

export function OfferCard({ offer }: { offer: OfferPublic }) {
  const t = useTranslations();
  const locale = (useLocale() as AppLocale) || 'en';
  const { showToast } = useBasket();

  const tagClass = offer.type.toLowerCase();
  const tagText =
    offer.type === 'FOOD'
      ? t('tab_food')
      : offer.type === 'EVENT'
        ? t('tab_events')
        : t('tab_promos');

  let metaText = offer.meta ?? '';
  if (offer.eventDate) {
    const formatted = new Date(`${offer.eventDate}T12:00:00Z`).toLocaleDateString(
      LOCALE_TO_INTL[locale] ?? 'en-GB',
      { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' },
    );
    metaText = offer.eventTime ? `${formatted} · ${offer.eventTime}` : formatted;
  }

  const copyCode = async () => {
    if (!offer.promoCode) return;
    try {
      await navigator.clipboard.writeText(offer.promoCode);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
    showToast(`${t('copied')} · ${offer.promoCode}`);
  };

  const reserveHref = (() => {
    const params = new URLSearchParams();
    if (offer.eventDate) params.set('date', offer.eventDate);
    if (offer.eventTime) params.set('time', offer.eventTime);
    if (offer.bookingPrefill?.party) params.set('party', String(offer.bookingPrefill.party));
    if (offer.bookingPrefill?.notes) params.set('notes', offer.bookingPrefill.notes);
    else if (offer.type === 'EVENT') params.set('notes', offer.title);
    const qs = params.toString();
    return qs ? `/reservations?${qs}` : '/reservations';
  })();

  return (
    <article className="offer">
      <span className={`tag ${tagClass}`}>{tagText}</span>
      <h3 className="h3">{offer.title}</h3>
      <p>{offer.description}</p>
      {metaText && (
        <div className="meta">
          <Icon name={offer.eventDate ? 'clock' : 'check'} />
          <span>{metaText}</span>
        </div>
      )}
      <div className="foot-row">
        {offer.promoCode && (
          <>
            <span className="code">{offer.promoCode}</span>
            <button type="button" className="btn ghost sm" onClick={() => void copyCode()}>
              <Icon name="copy" />
              <span>{t('copy')}</span>
            </button>
          </>
        )}
        {(offer.eventDate || offer.bookingPrefill) && (
          <Link href={reserveHref} className="btn sm">
            {t(offer.eventDate ? 'book_event' : 'cta_book')}
          </Link>
        )}
      </div>
    </article>
  );
}
