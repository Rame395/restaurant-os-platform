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
            <span className="price">
              {m.priceMinor == null
                ? t('ask')
                : formatMoney(m.priceMinor, settings.currencySymbol)}
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
