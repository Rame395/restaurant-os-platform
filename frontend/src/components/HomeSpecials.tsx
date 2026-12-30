'use client';

import { useTranslations } from 'next-intl';
import { formatMoney, type MenuItemPublic } from '@shabankyo/shared';
import { ArtworkFrame } from './ArtworkFrame';
import { useBasket } from './BasketProvider';

export function HomeSpecials({ specials }: { specials: MenuItemPublic[] }) {
  const t = useTranslations();
  const { openDish, settings } = useBasket();

  return (
    <div className="cards3 home-specials-rail">
      {specials.map((m) => (
        <button
          key={m.id}
          type="button"
          className="dish special hov"
          onClick={() => openDish(m)}
        >
          <ArtworkFrame
            artKey={m.slug}
            label={`${t('photo')} · ${m.name}`}
            imageUrl={m.imageUrl}
            isSpecial
          />
          <div className="row">
            <h3>{m.name}</h3>
            <span className="price inline-flex items-baseline gap-1.5">
              {m.priceMinor == null ? (
                t('ask')
              ) : (
                <>
                  <span>{formatMoney(m.priceMinor, settings.currencySymbol)}</span>
                  {m.originalPriceMinor != null && (
                    <span className="price-orig">
                      {formatMoney(m.originalPriceMinor, settings.currencySymbol)}
                    </span>
                  )}
                </>
              )}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
